-- Receiving a delivery makes it available for reconciliation only.
alter table kh_grow_private.writer_control add column account_inbox boolean not null default false;
create table kh_grow_private.account_deliveries (
  tx text primary key, ref text, uuid_hash text, param_hash text,
  payment_day date not null, minor bigint not null check(minor>0),
  profile text not null check(profile ~ '^[0-9]{16}$'),
  received_at timestamptz not null default clock_timestamp()
);
create table kh_grow_private.account_status (
  singleton boolean primary key default true check(singleton),
  last_unmatched timestamptz, profile text check(profile ~ '^[0-9]{16}$'),
  unmatched bigint not null default 0
);
insert into kh_grow_private.account_status default values;
alter table kh_grow_private.account_deliveries enable row level security;
alter table kh_grow_private.account_status enable row level security;
revoke all on kh_grow_private.account_status, kh_grow_private.account_deliveries
  from public,anon,authenticated,service_role,kh_grow_ingest;
create or replace function kh_grow_gateway.hook_check_v1(message text, mac text)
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
    where singleton and not allow_pending and not allow_unassigned for update)
    or exists (select from kh_grow_private.campaign where enabled) then return 'closed'; end if;
  if e->>'op'='state' then
    if exists (select from kh_grow_private.writer_control where account_inbox)
      then return 'listening'; end if;
    if exists (select from kh_grow_private.hook_check where singleton and seen_at is null
      and clock_timestamp() >= opens_at and clock_timestamp() < expires_at)
      then return 'open'; end if;
    return 'closed';
  end if;
  -- A bounded technical diagnosis is useful even if the assumed shape was wrong.
  -- No arbitrary strings, field names, body, or request headers.
  if e ? 'profile' and coalesce(e->>'profile','') !~ '^[0-9]{16}$' then return 'denied'; end if;
  if e->>'op'='delivery' then
    if not (e ? 'profile') or e - array['aud','iat','op','profile','tx','ref','uuid','param','day','minor'] <> '{}'::jsonb
      then return 'denied'; end if;
    perform 1 from kh_grow_private.writer_control where singleton and account_inbox for update;
    if not found then return 'closed'; end if;
    if e->>'tx' is null then
      update kh_grow_private.account_status set last_unmatched=clock_timestamp(),
        profile=e->>'profile', unmatched=unmatched+1 where singleton;
      return 'inspected';
    end if;
    if coalesce(e->>'tx','') !~ '^[a-f0-9]{64}$' or coalesce(e->>'minor','') !~ '^[1-9][0-9]{0,11}$'
      or coalesce(e->>'day','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      or (e->>'uuid' is not null and e->>'uuid' !~ '^[a-f0-9]{64}$')
      or (e->>'ref' is not null and e->>'ref' !~ '^[a-f0-9]{64}$')
      or (e->>'param' is not null and e->>'param' !~ '^[a-f0-9]{64}$')
      then return 'denied'; end if;
    if exists(select from kh_grow_private.account_deliveries where tx=e->>'tx') then return 'duplicate'; end if;
    if (select count(*) from kh_grow_private.account_deliveries)>=5000 then return 'full'; end if;
    insert into kh_grow_private.account_deliveries(tx,ref,uuid_hash,param_hash,payment_day,minor,profile)
      values(e->>'tx',e->>'ref',e->>'uuid',e->>'param',(e->>'day')::date,(e->>'minor')::bigint,e->>'profile');
    return 'queued';
  end if;
  if e->>'op'='inspect' then
    if not (e ? 'profile') or e - array['aud','op','iat','profile'] <> '{}'::jsonb
      then return 'denied'; end if;
    t := clock_timestamp();
    update kh_grow_private.hook_check set profile_at=t, wire_profile=e->>'profile'
      where singleton and seen_at is null and profile_at is null and t>=opens_at and t<expires_at
      and (e->>'iat')::bigint >= floor(extract(epoch from opens_at));
    if found then return 'inspected'; end if;
    return 'closed';
  end if;
  if e->>'op' is distinct from 'observe'
    or e - array['aud','op','iat','tx','uuid','param','present','shape','extra','profile'] <> '{}'::jsonb
    or coalesce(e->>'tx','') !~ '^[a-f0-9]{64}$'
    or coalesce(e->>'uuid','') !~ '^[a-f0-9]{64}$'
    or (e->>'param' is not null and e->>'param' !~ '^[a-f0-9]{64}$')
    or jsonb_typeof(e->'present') is distinct from 'boolean'
    or jsonb_typeof(e->'shape') is distinct from 'boolean'
    or jsonb_typeof(e->'extra') is distinct from 'boolean'
    then return 'denied'; end if;
  perform 1 from kh_grow_private.hook_check where singleton and seen_at is null for update;
  t := clock_timestamp();
  update kh_grow_private.hook_check set seen_at=t,
    profile_at=case when e ? 'profile' then t else profile_at end,
    wire_profile=coalesce(e->>'profile',wire_profile), trial_tag=e->>'tx', uuid_hash=e->>'uuid',
    param_hash=e->>'param', param_present=(e->>'present')::boolean, shape_ok=(e->>'shape')::boolean,
    extra_fields=(e->>'extra')::boolean
    where singleton and seen_at is null and t >= opens_at and t < expires_at
      and (e->>'iat')::bigint >= floor(extract(epoch from opens_at));
  if found then return 'observed'; end if;
  return 'closed';
end $$;
notify pgrst, 'reload schema';
