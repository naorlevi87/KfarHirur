-- Private operator statement, NOT a migration. Run once with bound parameters
-- only after confirming the subscription. Does not enable writes or publishing.
-- $1 first eligible Israeli calendar day (YYYY-MM-DD), $2 approved full checkout.
-- No trial ID is needed. The immutable scope itself includes the cutoff day.
with input as (
  select to_char($1::date,'YYYY-MM-DD') as first_day, $2::text as link
  where $1::date between date '2000-01-01' and date '2099-12-31'
    and $2::text ~ '^https://pay[.]grow[.]link/[A-Za-z0-9_-]{1,200}$'
), scope as (
  select i.*,decode(s.decrypted_secret,'hex') as secret
  from input i join vault.decrypted_secrets s on s.name='kh_grow_match_v1'
  where not exists(select from kh_grow_private.settled)
    and exists(select from kh_grow_private.writer_control where singleton
      and not allow_pending and not allow_unassigned)
)
insert into kh_grow_private.campaign(binding,checkout,trial_tag)
select encode(extensions.hmac(convert_to(
    '["kh-settled-v1","scope","grow-account-hook","joz-crowdfunding-' ||
    first_day || '","' || link || '"]','UTF8'),secret,'sha256'),'hex'),
  link,
  -- Reserved domain for a day exclusion, never the identifier of a payment.
  encode(extensions.hmac(convert_to('kh-hook-cutoff-v1:' || first_day,'UTF8'),secret,'sha256'),'hex')
from scope
on conflict do nothing;
