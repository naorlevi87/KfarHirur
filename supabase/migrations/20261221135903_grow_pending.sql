-- No login/password, public RPC, dashboard, counter or trigger is provisioned.
-- A DBA must separately provision the dedicated writer to enable ingestion.
create role kh_grow_ingest nologin noinherit nobypassrls;
create schema kh_grow_private;
revoke all on schema kh_grow_private from public, anon, authenticated, service_role;

create table kh_grow_private.pending (
  page_id integer not null check (page_id = 3228720),
  transaction_tag text not null check (transaction_tag ~ '^[0-9a-f]{64}$'),
  event_tag text not null check (event_tag ~ '^[0-9a-f]{64}$'),
  field_names text[] not null check (
    array_length(field_names, 1) between 2 and 20
    and field_names @> array['paymentLinkId','transactionId']
    and field_names <@ array[
      'transactionId','transactionCode','paymentLinkId','paymentLinkProcessId',
      'status','statusCode','paymentStatus','sum','paymentSum','currency',
      'currencyCode','transactionType','transactionTypeId','paymentType',
      'paymentDate','processId','eventType','originalTransactionId','signature','hmac'
    ]
  ),
  signature_header_present boolean not null,
  received_at timestamptz not null default clock_timestamp(),
  primary key (page_id, transaction_tag, event_tag)
);
alter table kh_grow_private.pending enable row level security;
revoke all on kh_grow_private.pending from public, anon, authenticated, service_role, kh_grow_ingest;

create function kh_grow_private.enqueue(
  p_page integer, p_transaction text, p_event text, p_fields text[], p_signature boolean
) returns text language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize the bounded inbox check. A retry after a lost response must
  -- succeed even if capacity is now exhausted. Never evict pending evidence.
  perform pg_catalog.pg_advisory_xact_lock(3228720, 1);
  if exists (
    select from kh_grow_private.pending
    where page_id = p_page and transaction_tag = p_transaction and event_tag = p_event
  ) then
    return 'duplicate';
  end if;
  if (select count(*) from kh_grow_private.pending) >= 5000 then
    return 'full';
  end if;
  insert into kh_grow_private.pending
    (page_id, transaction_tag, event_tag, field_names, signature_header_present)
    values (p_page, p_transaction, p_event, p_fields, p_signature);
  return 'stored';
end;
$$;
revoke all on function kh_grow_private.enqueue(integer,text,text,text[],boolean)
  from public, anon, authenticated, service_role;
grant usage on schema kh_grow_private to kh_grow_ingest;
grant execute on function kh_grow_private.enqueue(integer,text,text,text[],boolean)
  to kh_grow_ingest;
