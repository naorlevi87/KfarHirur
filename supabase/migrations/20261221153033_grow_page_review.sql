-- Narrow the previously disabled review writer. No mode accepts the earlier
-- unscoped envelope. A page declaration is a filter, not proof of payment.
alter table kh_grow_private.writer_control
  add column last_page_review_check timestamptz;

create or replace function kh_grow_gateway.review_v1(message text, mac text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  writer_key text;
  envelope jsonb;
  diagnostic boolean;
  expected_ref text;
begin
  if message is null or octet_length(message) > 1024 or mac is null or mac !~ '^[0-9a-f]{64}$' then
    return 'denied';
  end if;
  select decrypted_secret into writer_key from vault.decrypted_secrets where name='kh_grow_writer_v1';
  if writer_key is null or extensions.digest(extensions.hmac(message,writer_key,'sha256'),'sha256')
    is distinct from extensions.digest(decode(mac,'hex'),'sha256') then
    return 'denied';
  end if;
  envelope := message::jsonb;
  if (envelope->>'aud') is distinct from 'kh-grow-page-review-v2'
    or (envelope->>'page') is distinct from '3228720'
    or (envelope->>'mode') is null or envelope->>'mode' not in ('page-review','check-page-review')
    or (envelope->>'iat') is null
    or abs(extract(epoch from clock_timestamp()) - (envelope->>'iat')::bigint) > 60
    or envelope - array['tx','ref','event','aud','mode','iat','page'] <> '{}'::jsonb then
    return 'denied';
  end if;
  diagnostic := envelope->>'mode' = 'check-page-review';
  perform pg_catalog.pg_advisory_xact_lock(3228720,2);
  if not exists (select from kh_grow_private.writer_control
    where singleton and not allow_pending and allow_unassigned = (not diagnostic) for update) then
    return 'disabled';
  end if;
  if diagnostic then
    -- Fixed synthetic approval: also check that the two match keys agree.
    select encode(extensions.hmac(
      convert_to('["grow-review-v1","ref","000012","2000-01-02",100]', 'UTF8'),
      decode(decrypted_secret,'hex'), 'sha256'), 'hex') into expected_ref
    from vault.decrypted_secrets where name='kh_grow_match_v1';
    if expected_ref is null or expected_ref is distinct from (envelope->>'ref') then
      return 'denied';
    end if;
  end if;
  if exists (select from kh_grow_private.unassigned where event_tag=envelope->>'event'
    and tx_tag=envelope->>'tx' and ref_tag is not distinct from (envelope->>'ref')) then
    return 'duplicate';
  end if;
  if (select count(*) from kh_grow_private.unassigned) >= 500 then return 'full'; end if;
  begin
    insert into kh_grow_private.unassigned(event_tag, tx_tag, ref_tag)
      values (envelope->>'event',envelope->>'tx',envelope->>'ref');
    if not diagnostic then return 'stored'; end if;
    if not exists (select from kh_grow_private.unassigned
        where event_tag=envelope->>'event' and ref_tag=expected_ref and tx_tag=envelope->>'tx') then
      raise exception 'synthetic comparison failed';
    end if;
    raise exception using errcode='KH002', message='rollback synthetic record';
  exception when sqlstate 'KH002' then
    if not diagnostic or exists (select from kh_grow_private.unassigned
        where event_tag=envelope->>'event') then raise; end if;
    update kh_grow_private.writer_control set last_page_review_check=clock_timestamp() where singleton;
    return 'checked';
  end;
end $$;
