alter table public.members add column if not exists full_name_ar text;

-- Member rows are created by the Auth signup trigger. Keep access fields out of client inserts.
drop policy if exists "Allow individual insert" on public.members;

create or replace function public.handle_new_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.members (
    id, its_id, full_name, role, mobile, email, city_raza, mohalla,
    cameras, lenses, other_equipment, status
  )
  values (
    new.id,
    new.raw_user_meta_data->>'its_id',
    new.raw_user_meta_data->>'full_name',
    case
      when new.raw_user_meta_data->>'role' in ('photographer', 'videographer', 'coordinator')
        then new.raw_user_meta_data->>'role'
      else 'photographer'
    end,
    coalesce(new.raw_user_meta_data->>'mobile', ''),
    new.email,
    new.raw_user_meta_data->>'city_raza',
    new.raw_user_meta_data->>'mohalla',
    array(select pg_catalog.jsonb_array_elements_text(coalesce(new.raw_user_meta_data->'cameras', '[]'::jsonb))),
    array(select pg_catalog.jsonb_array_elements_text(coalesce(new.raw_user_meta_data->'lenses', '[]'::jsonb))),
    new.raw_user_meta_data->>'other_equipment',
    'pending'
  );
  return new;
end;
$$;

revoke execute on function public.handle_new_member() from public, anon, authenticated;

create schema if not exists private;

create function private.guard_member_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if (new.id, new.its_id, new.created_at) is distinct from (old.id, old.its_id, old.created_at) then
    raise exception 'Member identifiers cannot be edited.' using errcode = '42501';
  end if;

  if (new.email, new.mobile) is distinct from (old.email, old.mobile) then
    raise exception 'Contact changes require verification.' using errcode = '42501';
  end if;

  if old.id is distinct from (select auth.uid())
    or (new.role, new.roles, new.hr_permissions, new.status, new.sharaf_status, new.sharaf_zone, new.sharaf_seat)
      is distinct from (old.role, old.roles, old.hr_permissions, old.status, old.sharaf_status, old.sharaf_zone, old.sharaf_seat)
  then
    if not exists (
      select 1 from public.members as actor
      where actor.id = (select auth.uid()) and actor.role = 'admin' and actor.status = 'approved'
    ) then
      raise exception 'Only an approved administrator can make this change.' using errcode = '42501';
    end if;
  end if;

  if old.id = (select auth.uid()) and old.status <> 'approved'
    and (new.full_name, new.full_name_ar, new.city_raza, new.city_domicile, new.date_arrival,
         new.mohalla, new.cameras, new.lenses, new.other_equipment)
      is distinct from (old.full_name, old.full_name_ar, old.city_raza, old.city_domicile, old.date_arrival,
                        old.mohalla, old.cameras, old.lenses, old.other_equipment)
  then
    raise exception 'Your membership must be approved before you can edit your details.' using errcode = '42501';
  end if;

  if new.full_name is distinct from old.full_name and char_length(btrim(new.full_name)) < 3 then
    raise exception 'Enter at least three characters for your full name.' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function private.guard_member_profile_update() from public, anon, authenticated;

create trigger guard_member_profile_update
before update on public.members
for each row execute function private.guard_member_profile_update();
