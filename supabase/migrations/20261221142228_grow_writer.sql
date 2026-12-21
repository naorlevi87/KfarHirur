-- An authenticated, write-only capability. Never grant direct login or table
-- access to the application, or expose the definer in a Data API schema.
alter role kh_grow_ingest nologin;
create schema kh_grow_gateway;
revoke all on schema kh_grow_gateway from public, anon, authenticated, service_role;
create table kh_grow_private.writer_control (
  singleton boolean primary key default true check (singleton),
  allow_pending boolean not null default false,
  last_synthetic_check timestamptz
);
alter table kh_grow_private.writer_control enable row level security;
revoke all on kh_grow_private.writer_control from public, anon, authenticated, service_role, kh_grow_ingest;
insert into kh_grow_private.writer_control default values;

-- Only newly generated, dedicated secrets. No secret literals in migration history.
do $$
begin
  perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'kh_grow_writer_v1');
  perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'kh_grow_match_v1');
end $$;

create function kh_grow_gateway.receive_v1(message text, mac text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  writer_key text;
  envelope jsonb;
  fields text[];
  outcome text;
  checked boolean := false;
begin
  if message is null or octet_length(message) > 2048 or mac is null or mac !~ '^[0-9a-f]{64}$' then
    return 'denied';
  end if;
  select decrypted_secret into writer_key from vault.decrypted_secrets where name = 'kh_grow_writer_v1';
  if writer_key is null or extensions.digest(extensions.hmac(message, writer_key, 'sha256'), 'sha256')
      is distinct from extensions.digest(decode(mac, 'hex'), 'sha256') then
    return 'denied';
  end if;
  envelope := message::jsonb;
  if (envelope->>'aud') is distinct from 'kh-grow-v1'
      or (envelope->>'page') is distinct from '3228720'
      or (envelope->>'iat') is null
      or abs(extract(epoch from clock_timestamp()) - (envelope->>'iat')::bigint) > 60 then
    return 'denied';
  end if;
  fields := array(select jsonb_array_elements_text(envelope->'fields'));
  if envelope->>'mode' = 'check' then
    -- Exercise the real writer twice in an isolated subtransaction. Roll back
    -- before returning, then commit just a separate readiness timestamp.
    begin
      outcome := kh_grow_private.enqueue(3228720, envelope->>'transaction',
        envelope->>'event', fields, false);
      if outcome is distinct from 'stored' then return 'unavailable'; end if;
      outcome := kh_grow_private.enqueue(3228720, envelope->>'transaction',
        envelope->>'event', fields, false);
      if outcome is distinct from 'duplicate' then raise exception 'unexpected retry result'; end if;
      raise exception using errcode='KH001', message='rollback synthetic record';
    exception when sqlstate 'KH001' then
      checked := true;
    end;
    if checked and not exists (select from kh_grow_private.pending
        where page_id=3228720 and transaction_tag=envelope->>'transaction' and event_tag=envelope->>'event') then
      update kh_grow_private.writer_control set last_synthetic_check=clock_timestamp() where singleton;
      if found then return 'checked'; end if;
    end if;
    return 'unavailable';
  end if;
  if (envelope->>'mode') is distinct from 'pending' or not exists
    (select from kh_grow_private.writer_control where singleton and allow_pending) then
    return 'disabled';
  end if;
  return kh_grow_private.enqueue(3228720, envelope->>'transaction',
    envelope->>'event', fields, (envelope->>'signatureHint')::boolean);
end $$;
revoke all on function kh_grow_gateway.receive_v1(text,text) from public, anon, authenticated, service_role;
grant usage on schema kh_grow_gateway to anon;
grant execute on function kh_grow_gateway.receive_v1(text,text) to anon;

create function public.kh_grow_receive_v1(message text, mac text)
returns text language sql volatile security invoker set search_path = '' as $$
  select kh_grow_gateway.receive_v1(message, mac)
$$;
revoke all on function public.kh_grow_receive_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function public.kh_grow_receive_v1(text,text) to anon;
notify pgrst, 'reload schema';
