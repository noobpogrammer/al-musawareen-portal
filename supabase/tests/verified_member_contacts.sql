-- Run in a test database. Roll back the fixtures and queued messages together.
begin;

do $$
<<verified_member_contacts>>
declare
  member_id uuid := gen_random_uuid();
  operator_id uuid := gen_random_uuid();
  mobile_code uuid := gen_random_uuid();
  stale_mobile_code uuid := gen_random_uuid();
  recovery_code uuid := gen_random_uuid();
  digest text := repeat('a', 64);
  reply jsonb;
begin
  if has_function_privilege('authenticated', 'public.request_member_contact_code(uuid,text,text,text,uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.verify_member_contact_code(uuid,text,uuid,text)', 'EXECUTE')
  then raise exception 'Clients can call the contact verification RPCs directly'; end if;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data)
  values
    (member_id, 'original@example.invalid', now(), '{"its_id":"99182791","full_name":"Contact Test Member","mobile":"03001234567"}', '{}'),
    (operator_id, 'operator@example.invalid', now(), '{"its_id":"99182792","full_name":"Contact Test Operator"}', '{"it_support":true}');
  update public.members set status = 'approved' where id in (member_id, operator_id);

  reply := public.request_member_contact_code(member_id, 'mobile', null, '+923001112222', mobile_code, digest);
  if reply is distinct from '{"status":"issued","recipient":"original@example.invalid"}'::jsonb then
    raise exception 'Mobile code must go to the existing Auth email';
  end if;
  if public.request_member_contact_code(member_id, 'mobile', null, '+923001112222', gen_random_uuid(), digest)->>'status' <> 'rate_limited' then
    raise exception 'Resending a code too soon should be blocked';
  end if;
  if public.verify_member_contact_code(operator_id, 'mobile', mobile_code, digest)->>'status' <> 'invalid_code' then
    raise exception 'The code must be bound to the member session';
  end if;
  if public.verify_member_contact_code(member_id, 'mobile', mobile_code, repeat('b', 64))->>'status' <> 'invalid_code' then
    raise exception 'An incorrect mobile code was accepted';
  end if;
  if public.verify_member_contact_code(member_id, 'mobile', mobile_code, digest)->>'mobile' is distinct from '+923001112222' then
    raise exception 'A correct mobile code did not save the new number';
  end if;
  if public.verify_member_contact_code(member_id, 'mobile', mobile_code, digest)->>'status' <> 'expired' then
    raise exception 'A consumed mobile code could be used again';
  end if;
  if (select mobile from public.members where id = member_id) is distinct from '+923001112222' then
    raise exception 'The verified mobile number was not persisted';
  end if;

  -- Open another mobile challenge so recovery can invalidate a code sent to the old inbox.
  update private.member_contact_challenges set requested_at = now() - interval '2 minutes'
  where kind = 'mobile' and member_contact_challenges.member_id = verified_member_contacts.member_id;
  if public.request_member_contact_code(member_id, 'mobile', null, '+923009998888', stale_mobile_code, digest)->>'status' <> 'issued' then
    raise exception 'Could not create the second mobile challenge';
  end if;

  if public.request_member_contact_code(member_id, 'email', '99182791', 'replacement@example.invalid', recovery_code, digest)->>'status' <> 'forbidden' then
    raise exception 'A member without IT permission started email recovery';
  end if;
  begin
    update auth.users set email_change = 'other@example.invalid' where id = member_id;
    raise exception 'Native self-service email change was not blocked';
  exception when insufficient_privilege then null;
  end;
  begin
    update auth.users set email = 'other@example.invalid' where id = member_id;
    raise exception 'An unverified Auth email change was not blocked';
  exception when insufficient_privilege then null;
  end;

  reply := public.request_member_contact_code(operator_id, 'email', '99182791', 'replacement@example.invalid', recovery_code, digest);
  if reply is distinct from '{"status":"issued","recipient":"replacement@example.invalid"}'::jsonb then
    raise exception 'IT recovery code must go to the new email only';
  end if;
  if public.verify_member_contact_code(member_id, 'email', recovery_code, digest)->>'status' <> 'invalid_code' then
    raise exception 'The member used an IT recovery code without being the requesting operator';
  end if;
  if public.verify_member_contact_code(operator_id, 'email', recovery_code, digest)->>'status' <> 'authorized' then
    raise exception 'An authorized operator could not verify the recovery code';
  end if;
  begin
    update auth.users set email = 'different@example.invalid' where id = member_id;
    raise exception 'Recovery approved a different destination';
  exception when insufficient_privilege then null;
  end;

  update auth.users set email = 'replacement@example.invalid' where id = member_id;
  if (select email from public.members where id = member_id) is distinct from 'replacement@example.invalid' then
    raise exception 'Login and member emails are out of sync';
  end if;
  if (select it_user_id from private.member_email_recovery_audit where member_email_recovery_audit.member_id = verified_member_contacts.member_id) is distinct from operator_id then
    raise exception 'The email recovery audit omitted the IT operator';
  end if;
  if public.verify_member_contact_code(member_id, 'mobile', stale_mobile_code, digest)->>'status' <> 'expired' then
    raise exception 'A mobile code remained usable after the sign-in email changed';
  end if;
end;
$$;

rollback;
