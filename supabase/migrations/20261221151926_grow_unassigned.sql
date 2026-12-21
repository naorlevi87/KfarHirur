-- No page ID, payload, payer, plaintext identifiers, amount, or credit state.
-- This queue cannot write to the page-bound inbox or the counter.
alter table kh_grow_private.writer_control
  add column allow_unassigned boolean not null default false,
  add constraint single_grow_mode check (not (allow_pending and allow_unassigned));

create table kh_grow_private.unassigned (
  event_tag text primary key check (event_tag ~ '^[0-9a-f]{64}$'),
  tx_tag text not null check (tx_tag ~ '^[0-9a-f]{64}$'),
  ref_tag text check (ref_tag ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default clock_timestamp()
);
alter table kh_grow_private.unassigned enable row level security;
revoke all on kh_grow_private.unassigned from public, anon, authenticated, service_role, kh_grow_ingest;

create function kh_grow_gateway.review_v1(message text, mac text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  writer_key text;
  envelope jsonb;
begin
  if message is null or octet_length(message) > 1024 or mac is null or mac !~ '^[0-9a-f]{64}$' then
    return 'denied';
  end if;
  if not exists (select from kh_grow_private.writer_control where singleton and allow_unassigned) then
    return 'disabled';
  end if;
  select decrypted_secret into writer_key from vault.decrypted_secrets where name='kh_grow_writer_v1';
  if writer_key is null or extensions.digest(extensions.hmac(message,writer_key,'sha256'),'sha256')
    is distinct from extensions.digest(decode(mac,'hex'),'sha256') then
    return 'denied';
  end if;
  envelope := message::jsonb;
  if (envelope->>'aud') is distinct from 'kh-grow-review-v1'
    or (envelope->>'mode') is distinct from 'unassigned'
    or (envelope->>'iat') is null
    or abs(extract(epoch from clock_timestamp()) - (envelope->>'iat')::bigint) > 60
    or envelope - array['tx','ref','event','aud','mode','iat'] <> '{}'::jsonb then
    return 'denied';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(3228720,2);
  if not exists (select from kh_grow_private.writer_control where singleton and allow_unassigned for share) then
    return 'disabled';
  end if;
  if exists (select from kh_grow_private.unassigned where event_tag=envelope->>'event'
    and tx_tag=envelope->>'tx' and ref_tag is not distinct from (envelope->>'ref')) then
    return 'duplicate';
  end if;
  if (select count(*) from kh_grow_private.unassigned) >= 500 then return 'full'; end if;
  insert into kh_grow_private.unassigned(event_tag, tx_tag, ref_tag)
    values (envelope->>'event',envelope->>'tx',envelope->>'ref');
  return 'stored';
end $$;
revoke all on function kh_grow_gateway.review_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function kh_grow_gateway.review_v1(text,text) to anon;

create function public.kh_grow_review_v1(message text, mac text)
returns text language sql volatile security invoker set search_path = '' as $$
  select kh_grow_gateway.review_v1(message, mac)
$$;
revoke all on function public.kh_grow_review_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function public.kh_grow_review_v1(text,text) to anon;
notify pgrst, 'reload schema';
