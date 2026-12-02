import { useState, type ChangeEvent } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { compressProfilePhoto } from '../utils/compressProfilePhoto';
import { saveProfilePhoto } from '../utils/profilePhotos';
import { supabase } from '../utils/supabaseClient';
import AvatarPlaceholder from './AvatarPlaceholder';

interface ProfilePhotoUploadProps {
  src?: string;
  name: string;
  itsNumber: string;
  onUploaded: (url: string) => void;
}

export default function ProfilePhotoUpload({ src, name, itsNumber, onUploaded }: ProfilePhotoUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || uploading) return;

    setUploading(true);
    setError('');
    try {
      const photo = await compressProfilePhoto(file);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Please sign in again to update your profile photo.');

      const { data, error: profileError } = await supabase
        .from('members').select('dp_url').eq('id', user.id).eq('its_id', itsNumber).single();
      if (profileError) throw new Error('Could not load your current photo. Please try again.');

      onUploaded(await saveProfilePhoto(photo, user.id, data.dp_url));
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not upload your profile photo.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="shrink-0">
      <div className="relative w-fit ms-auto">
        <AvatarPlaceholder src={src} alt={name} sizeClassName="w-16 h-16" iconSizeClassName="w-7 h-7" className="border-2 border-[#BA8332]" />
        <label className="absolute -bottom-1 -right-1 z-10 bg-[#BA8332] hover:bg-[#a06e28] text-white p-1.5 rounded-full shadow-md cursor-pointer border border-white focus-within:ring-2 focus-within:ring-editorial-accent" title="Change profile photo">
          {uploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
          <input type="file" accept="image/*" aria-label="Change profile photo" className="sr-only" onChange={handleChange} disabled={uploading} />
        </label>
      </div>
      {error ? <p role="alert" className="mt-2 max-w-32 text-xs text-editorial-accent">{error}</p> : null}
    </div>
  );
}
