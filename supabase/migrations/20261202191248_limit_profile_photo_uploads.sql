insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dp-uploads', 'dp-uploads', true, 50000, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

create policy "Members can delete their unused profile photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'dp-uploads'
  and owner_id = (select auth.uid()::text)
  and not exists (
    select 1 from public.members as member
    where split_part(split_part(member.dp_url, '?', 1), '/storage/v1/object/public/dp-uploads/', 2) = storage.objects.name
  )
);
