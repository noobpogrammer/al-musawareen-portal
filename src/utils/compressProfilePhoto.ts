export const MAX_PROFILE_PHOTO_BYTES = 50_000;
export const PROFILE_PHOTO_TYPE = 'image/jpeg';

export async function compressProfilePhoto(file: File): Promise<Blob> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please choose an image file.');
  }

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode().catch(() => {
      throw new Error('This photo could not be opened. Try a JPEG, PNG, or WebP image.');
    });

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Photo compression is unavailable in this browser.');

    for (const maxSide of [320, 256, 192, 144]) {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.8, 0.65]) {
        const photo = await new Promise<Blob | null>(resolve => {
          canvas.toBlob(resolve, PROFILE_PHOTO_TYPE, quality);
        });
        if (!photo || photo.type !== PROFILE_PHOTO_TYPE) {
          throw new Error('This browser could not save the photo as a JPEG.');
        }
        if (photo.size <= MAX_PROFILE_PHOTO_BYTES) return photo;
      }
    }

    throw new Error('This photo could not be compressed to 50 KB. Please choose another image.');
  } finally {
    URL.revokeObjectURL(source);
  }
}
