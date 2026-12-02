create table private.member_contact_challenges (
  member_id uuid not null references public.members (id) on delete cascade,
  kind text not null check (kind in ('mobile', 'email')),
  actor_id uuid not null,
  challenge_id uuid not null unique,
  current_email text,
  proposed_value text,
  code_digest text,
  failed_attempts integer not null default 0,
  requested_at timestamptz not null,
  window_start timestamptz not null,
  send_count integer not null,
  email_authorized_until timestamptz,
  primary key (member_id, kind)
);

alter table private.member_contact_challenges enable row level security;

create table private.member_email_recovery_audit (
  id bigint generated always as identity primary key,
  member_id uuid not null,
  it_user_id uuid not null,
  changed_at timestamptz not null default now()
);

alter table private.member_email_recovery_audit enable row level security;

create function private.can_verify_member_contact(p_actor uuid, p_member uuid, p_kind text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.members as actor
    join auth.users as account on account.id = actor.id
    where actor.id = p_actor and actor.status = 'approved'
      and (
        (p_kind = 'mobile' and actor.id = p_member)
        or (p_kind = 'email' and account.raw_app_meta_data->'it_support' = 'true'::jsonb)
      )
  );
$$;

create function public.request_member_contact_code(
  p_actor uuid, p_kind text, p_its_id text, p_value text, p_challenge uuid, p_digest text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  auth_email text;
  confirmed_at timestamptz;
  target_status text;
  current_mobile text;
  request_time timestamptz := now();
  previous private.member_contact_challenges%rowtype;
  delivery_email text;
begin
  if not private.can_verify_member_contact(p_actor, p_actor, p_kind) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  if p_kind = 'mobile' then
    if p_value is null or p_value !~ '^\+?[0-9]{7,15}$' then
      return jsonb_build_object('status', 'invalid_value');
    end if;
    target_id := p_actor;
  else
    if p_its_id is null or p_its_id !~ '^[0-9]{8}$' or p_value is null or length(p_value) > 254
      or p_value !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$'
    then
      return jsonb_build_object('status', 'invalid_value');
    end if;
    select id into target_id from public.members where its_id = p_its_id;
  end if;

  -- Serialize issuance and verification with an Auth email change for this member.
  select email, email_confirmed_at into auth_email, confirmed_at
  from auth.users where id = target_id for update;

  select status, mobile into target_status, current_mobile from public.members where id = target_id;
  if auth_email is null or target_status is null or target_status not in ('approved', 'pending') then
    return jsonb_build_object('status', 'not_found');
  end if;

  if p_kind = 'mobile' then
    if confirmed_at is null then return jsonb_build_object('status', 'unconfirmed'); end if;
    if regexp_replace(current_mobile, '[^0-9+]', '', 'g') = p_value then
      return jsonb_build_object('status', 'unchanged');
    end if;
    delivery_email := auth_email;
  else
    if lower(auth_email) = p_value then return jsonb_build_object('status', 'unchanged'); end if;
    if exists (select 1 from auth.users where lower(email) = p_value and id <> target_id) then
      return jsonb_build_object('status', 'email_in_use');
    end if;
    delivery_email := p_value;
  end if;

  select * into previous from private.member_contact_challenges
  where member_id = target_id and kind = p_kind;

  if previous.requested_at > request_time - interval '1 minute'
    or (previous.window_start > request_time - interval '1 hour' and previous.send_count >= 5)
    or previous.email_authorized_until > request_time
  then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into private.member_contact_challenges (
    member_id, kind, actor_id, challenge_id, current_email, proposed_value, code_digest,
    requested_at, window_start, send_count
  ) values (
    target_id, p_kind, p_actor, p_challenge, auth_email, p_value, p_digest, request_time,
    case when previous.window_start > request_time - interval '1 hour' then previous.window_start else request_time end,
    case when previous.window_start > request_time - interval '1 hour' then previous.send_count + 1 else 1 end
  ) on conflict (member_id, kind) do update set
    actor_id = excluded.actor_id, challenge_id = excluded.challenge_id, current_email = excluded.current_email,
    proposed_value = excluded.proposed_value, code_digest = excluded.code_digest,
    requested_at = excluded.requested_at, window_start = excluded.window_start, send_count = excluded.send_count,
    failed_attempts = 0, email_authorized_until = null;

  return jsonb_build_object('status', 'issued', 'recipient', delivery_email);
end;
$$;

create function public.verify_member_contact_code(p_actor uuid, p_kind text, p_challenge uuid, p_digest text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  auth_email text;
  confirmed_at timestamptz;
  pending private.member_contact_challenges%rowtype;
begin
  select member_id into target_id from private.member_contact_challenges
  where challenge_id = p_challenge and actor_id = p_actor and kind = p_kind;

  if target_id is null or not private.can_verify_member_contact(p_actor, target_id, p_kind) then
    return jsonb_build_object('status', 'invalid_code');
  end if;

  select email, email_confirmed_at into auth_email, confirmed_at
  from auth.users where id = target_id for update;

  select * into pending from private.member_contact_challenges
  where challenge_id = p_challenge and actor_id = p_actor and kind = p_kind;

  if pending.code_digest is null or pending.requested_at <= now() - interval '10 minutes'
    or pending.failed_attempts >= 5 or auth_email is distinct from pending.current_email
    or (p_kind = 'mobile' and confirmed_at is null)
  then
    return jsonb_build_object('status', 'expired');
  end if;

  if pending.code_digest is distinct from p_digest then
    update private.member_contact_challenges set failed_attempts = failed_attempts + 1
    where challenge_id = p_challenge;
    if pending.failed_attempts >= 4 then return jsonb_build_object('status', 'expired'); end if;
    return jsonb_build_object('status', 'invalid_code');
  end if;

  if p_kind = 'mobile' then
    update public.members set mobile = pending.proposed_value
    where id = target_id and status = 'approved';
    if not found then return jsonb_build_object('status', 'forbidden'); end if;

    update private.member_contact_challenges set code_digest = null, proposed_value = null, current_email = null
    where challenge_id = p_challenge;
    return jsonb_build_object('status', 'saved', 'mobile', pending.proposed_value);
  end if;

  update private.member_contact_challenges set code_digest = null, email_authorized_until = now() + interval '1 minute'
  where challenge_id = p_challenge;
  return jsonb_build_object('status', 'authorized', 'member_id', target_id, 'email', pending.proposed_value);
end;
$$;

revoke execute on function private.can_verify_member_contact(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.request_member_contact_code(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.verify_member_contact_code(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.request_member_contact_code(uuid, text, text, text, uuid, text) to service_role;
grant execute on function public.verify_member_contact_code(uuid, text, uuid, text) to service_role;

create function private.enforce_member_email_recovery()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  operator_id uuid;
begin
  if not exists (select 1 from public.members where id = old.id) then return new; end if;

  if nullif(new.email_change, '') is not null and new.email_change is distinct from old.email_change then
    raise exception 'Member email changes are handled by IT.' using errcode = '42501';
  end if;

  if new.email is distinct from old.email then
    update private.member_contact_challenges as challenge
    set email_authorized_until = null, proposed_value = null, current_email = null
    where challenge.member_id = old.id and challenge.kind = 'email' and challenge.email_authorized_until > now()
      and challenge.current_email = old.email and challenge.proposed_value = lower(new.email)
      and private.can_verify_member_contact(challenge.actor_id, old.id, 'email')
    returning challenge.actor_id into operator_id;

    if operator_id is null then
      raise exception 'Member email changes require verified IT recovery.' using errcode = '42501';
    end if;

    update public.members set email = new.email where id = old.id and status in ('approved', 'pending');
    if not found then raise exception 'This membership cannot be recovered.' using errcode = '42501'; end if;

    insert into private.member_email_recovery_audit (member_id, it_user_id) values (old.id, operator_id);
  end if;

  return new;
end;
$$;

revoke execute on function private.enforce_member_email_recovery() from public, anon, authenticated;

create trigger enforce_member_email_recovery
before update of email, email_change on auth.users
for each row when (old.email is distinct from new.email or old.email_change is distinct from new.email_change)
execute function private.enforce_member_email_recovery();
