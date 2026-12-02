import { supabase } from './supabaseClient';
import { MAX_PROFILE_PHOTO_BYTES, PROFILE_PHOTO_TYPE } from './compressProfilePhoto';

const bucket = supabase.storage.from('dp-uploads');
const publicUrlPrefix = bucket.getPublicUrl('').data.publicUrl;
const pendingUploads = new Map<string, Promise<string | null>>();

export async function saveProfilePhoto(photo: Blob, userId: string, previousUrl: string | null) {
  if (photo.type !== PROFILE_PHOTO_TYPE || photo.size === 0 || photo.size > MAX_PROFILE_PHOTO_BYTES) {
    throw new Error('The profile photo must be a JPEG up to 50 KB.');
  }

  const path = `${userId}-${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await bucket.upload(path, photo, { contentType: photo.type });
  if (uploadError) throw new Error(uploadError.message);

  const publicUrl = bucket.getPublicUrl(path).data.publicUrl;
  const update = supabase.from('members').update({ dp_url: publicUrl }).eq('id', userId);
  const { data, error } = await (previousUrl === null
    ? update.is('dp_url', null)
    : update.eq('dp_url', previousUrl)).select('id').maybeSingle();

  if (error || !data) {
    // A failed response can leave the outcome unknown. Only clean up a confirmed no-op.
    if (!error) await removeUnusedPhoto(path);
    throw new Error('Could not save the profile photo. Refresh the page and try again.');
  }

  if (previousUrl?.startsWith(publicUrlPrefix)) {
    const previousPath = previousUrl.slice(publicUrlPrefix.length);
    // All portal uploads use a single filename in the bucket root.
    if (/^[\w.-]+$/.test(previousPath)) await removeUnusedPhoto(previousPath);
  }

  return publicUrl;
}

async function removeUnusedPhoto(path: string) {
  try {
    const { error } = await bucket.remove([path]);
    if (error) console.warn('Could not remove the unused profile photo:', error.message);
  } catch (error) {
    console.warn('Could not remove the unused profile photo:', error);
  }
}

const registrationPhotoKey = (userId: string) => `al_musawareen_registration_photo_v1:${userId}`;

export async function keepRegistrationPhoto(userId: string, photo: Blob) {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });
  localStorage.setItem(registrationPhotoKey(userId), dataUrl);
}

export function uploadRegistrationPhoto(userId: string, currentUrl: string | null) {
  const existingUpload = pendingUploads.get(userId);
  if (existingUpload) return existingUpload;

  const upload = (async () => {
    let savedUrl = currentUrl;
    try {
      const key = registrationPhotoKey(userId);
      const dataUrl = localStorage.getItem(key);
      if (!dataUrl?.startsWith('data:image/jpeg;base64,')) return currentUrl;

      savedUrl ??= await saveProfilePhoto(
        await (await fetch(dataUrl)).blob(), userId, null,
      );
      localStorage.removeItem(key);
    } catch (error) {
      console.warn('Could not finish uploading the registration photo:', error);
    }
    return savedUrl;
  })().finally(() => pendingUploads.delete(userId));

  pendingUploads.set(userId, upload);
  return upload;
}
