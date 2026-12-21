-- An operator opens one short window by inserting a singleton. There is no
-- path from this unverified observation to a credential or a ledger write.
create table kh_grow_private.hook_check (
  singleton boolean primary key default true check (singleton),
  opens_at timestamptz not null default now(),
  expires_at timestamptz not null,
  seen_at timestamptz,
  trial_tag text check (trial_tag ~ '^[0-9a-f]{64}$'),
  uuid_hash text check (uuid_hash ~ '^[0-9a-f]{64}$'),
  param_hash text check (param_hash ~ '^[0-9a-f]{64}$'),
  param_present boolean,
  shape_ok boolean,
  extra_fields boolean,
  check (expires_at > opens_at and expires_at <= opens_at + interval '30 minutes'),
  check (seen_at is null or (seen_at >= opens_at and seen_at < expires_at
    and trial_tag is not null and uuid_hash is not null))
);
alter table kh_grow_private.hook_check enable row level security;
revoke all on kh_grow_private.hook_check from public, anon, authenticated, service_role, kh_grow_ingest;

create function kh_grow_gateway.hook_check_v1(message text, mac text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  e jsonb;
  t timestamptz;
begin
  if message is null or octet_length(message)>640 or mac is null or mac !~ '^[0-9a-f]{64}$'
    then return 'denied'; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='kh_grow_writer_v1';
  if secret is null or extensions.digest(extensions.hmac(message,secret,'sha256'),'sha256')
    is distinct from extensions.digest(decode(mac,'hex'),'sha256') then return 'denied'; end if;
  e := message::jsonb;
  if jsonb_typeof(e) <> 'object' or e->>'aud' is distinct from 'kh-hook-check-v1'
    or coalesce(e->>'iat','') !~ '^[0-9]{10}$'
    or abs(extract(epoch from clock_timestamp()) - (e->>'iat')::bigint)>60
    then return 'denied'; end if;
  if not exists (select from kh_grow_private.writer_control
    where singleton and not allow_pending and not allow_unassigned for share)
    or exists (select from kh_grow_private.campaign where enabled) then return 'closed'; end if;
  if e->>'op'='state' then
    if exists (select from kh_grow_private.hook_check where singleton and seen_at is null
      and clock_timestamp() >= opens_at and clock_timestamp() < expires_at)
      then return 'open'; end if;
    return 'closed';
  end if;
  if e->>'op' is distinct from 'observe'
    or e - array['aud','op','iat','tx','uuid','param','present','shape','extra'] <> '{}'::jsonb
    or coalesce(e->>'tx','') !~ '^[a-f0-9]{64}$'
    or coalesce(e->>'uuid','') !~ '^[a-f0-9]{64}$'
    or (e->>'param' is not null and e->>'param' !~ '^[a-f0-9]{64}$')
    or jsonb_typeof(e->'present') is distinct from 'boolean'
    or jsonb_typeof(e->'shape') is distinct from 'boolean'
    or jsonb_typeof(e->'extra') is distinct from 'boolean'
    then return 'denied'; end if;
  perform 1 from kh_grow_private.hook_check where singleton and seen_at is null for update;
  t := clock_timestamp();
  update kh_grow_private.hook_check set seen_at=t, trial_tag=e->>'tx', uuid_hash=e->>'uuid',
    param_hash=e->>'param', param_present=(e->>'present')::boolean, shape_ok=(e->>'shape')::boolean,
    extra_fields=(e->>'extra')::boolean
    where singleton and seen_at is null and t >= opens_at and t < expires_at
      and (e->>'iat')::bigint >= floor(extract(epoch from opens_at));
  if found then return 'observed'; end if;
  return 'closed';
end $$;
revoke all on function kh_grow_gateway.hook_check_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function kh_grow_gateway.hook_check_v1(text,text) to anon;
create function public.kh_grow_hook_check_v1(message text, mac text)
returns text language sql volatile security invoker set search_path = '' as $$
  select kh_grow_gateway.hook_check_v1(message,mac)
$$;
revoke all on function public.kh_grow_hook_check_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function public.kh_grow_hook_check_v1(text,text) to anon;
notify pgrst, 'reload schema';
