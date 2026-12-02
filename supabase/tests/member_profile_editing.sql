-- Run against a test database with the member profile migration applied.
begin;

insert into auth.users (id, email, raw_user_meta_data)
values
  ('c83966a5-8226-43c8-b869-437ea793a961', 'profile-member@example.invalid',
   '{"its_id":"99182801","full_name":"Profile Test Member","role":"admin","mobile":"03001111111"}'),
  ('6fcb2d94-3de9-4ef3-a337-eafa7fea67a2', 'profile-admin@example.invalid',
   '{"its_id":"99182802","full_name":"Profile Test Admin","mobile":"03002222222"}'),
  ('0a6c5328-b42e-4436-894b-066abd4d27df', 'profile-coordinator@example.invalid',
   '{"its_id":"99182803","full_name":"Profile Test Coordinator","role":"coordinator","mobile":"03003333333"}');

do $$
begin
  if not exists (select 1 from public.members where its_id = '99182801' and role = 'photographer' and status = 'pending') then
    raise exception 'Signup must create a pending member with a permitted role';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"c83966a5-8226-43c8-b869-437ea793a961"}', true);

do $$
begin
  begin
    insert into public.members (id, its_id, full_name, email, mobile, status, role)
    values ('8f23f5cc-a095-4919-a1d6-3c0b98368870', '99182804', 'Attempted client insert', 'client-only@example.invalid', '', 'approved', 'admin');
    raise exception 'A client inserted a member directly';
  exception when insufficient_privilege then null;
  end;

  update public.members set dp_url = 'https://example.invalid/pending-photo.jpg' where its_id = '99182801';
  if not found then raise exception 'A pending member could not finish their signup photo upload'; end if;

  begin
    update public.members set full_name = 'Unauthorized pending profile edit' where its_id = '99182801';
    raise exception 'A pending member changed their name';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
update public.members set status = 'approved' where its_id in ('99182801', '99182803');
update public.members set role = 'admin', status = 'approved' where its_id = '99182802';
set local role authenticated;

do $$
declare
  forbidden_update text;
begin
  update public.members
  set full_name = 'Updated Profile Member', full_name_ar = 'اسم العضو', cameras = array['Camera, Mk II'], lenses = '{}'
  where its_id = '99182801';
  if not found then raise exception 'The member could not update their own profile'; end if;

  foreach forbidden_update in array array[
    'email = ''skip-verification@example.invalid''',
    'mobile = ''03009999999''',
    'its_id = ''99182999''',
    'role = ''admin''',
    'status = ''rejected'''
  ] loop
    begin
      execute 'update public.members set ' || forbidden_update || ' where its_id = ''99182801''';
      raise exception 'The update should have been rejected: %', forbidden_update;
    exception when insufficient_privilege then null;
    end;
  end loop;

  update public.members set full_name = 'Unauthorized Coordinator Name' where its_id = '99182803';
  if found then raise exception 'The member updated someone else''s profile'; end if;
end;
$$;

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0a6c5328-b42e-4436-894b-066abd4d27df"}', true);

do $$
begin
  begin
    update public.members set role = 'admin' where its_id = '99182801';
    if found then raise exception 'A coordinator assigned an administrator role'; end if;
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"6fcb2d94-3de9-4ef3-a337-eafa7fea67a2"}', true);

do $$
begin
  update public.members set status = 'rejected' where its_id = '99182801';
  if not found then raise exception 'The administrator could not change a member''s status'; end if;
end;
$$;

rollback;
