-- Operator-only prepared statement. Never place plaintext codes or credentials
-- in SQL. Bind $1 = lower hex SHA-256 of the trial transactionCode (exact UTF-8
-- bytes, case and leading zeros intact), $2 = approved checkout URL.
-- No data or digests are returned. Require INSERT 0 1. Both gates default off.
with input as (
  select $1::text as trial_digest, $2::text as link
  where $1::text ~ '^[a-f0-9]{64}$'
    and $1::text <> encode(extensions.digest(''::text,'sha256'),'hex')
    and $2::text ~ '^https://pay[.]grow[.]link/[A-Za-z0-9_-]{1,200}$'
), scope as (
  select i.*,decode(s.decrypted_secret,'hex') as secret
  from input i join vault.decrypted_secrets s on s.name='kh_grow_match_v1'
  where not exists(select from kh_grow_private.settled)
    and exists(select from kh_grow_private.writer_control where singleton
      and not allow_pending and not allow_unassigned)
), bound as (
  select *, encode(extensions.hmac(convert_to(
    '["kh-settled-v1","scope","grow-account-hook","joz-crowdfunding-v2","' ||
    link || '"]','UTF8'),secret,'sha256'),'hex') as binding
  from scope
)
insert into kh_grow_private.campaign(binding,checkout,trial_tag)
select binding,link,encode(extensions.hmac(convert_to(
  '["kh-settled-v1","transaction","' || binding || '","' || trial_digest || '"]',
  'UTF8'),secret,'sha256'),'hex')
from bound
on conflict do nothing;
