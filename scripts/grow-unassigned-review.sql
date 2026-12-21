-- Trusted operator only. Bind independently checked values from the Grow
-- report filtered to the confirmed fundraising page, never the HTTP payload.
-- $1 transactionId or NULL, $2 asmachta or NULL (preserve leading zeros),
-- $3 payment day in Israel, $4 page, $5 agorot, $6 ISO currency,
-- $7 confirmed settled and not reversed, $8 exactly one matching ledger row.
with evidence as (
  select $1::text as tx, $2::text as ref, to_char($3::date,'YYYY-MM-DD') as day
  where $4::text='3228720' and $5::int=100 and $6::text='ILS'
    and $7::boolean is true and $8::boolean is true and $3::date is not null
    and ($1::text is not null or $2::text is not null)
    and ($1::text is null or $1::text ~ '^[1-9][0-9]{0,19}$')
    and ($2::text is null or $2::text ~ '^[A-Za-z0-9-]{1,40}$')
), lookup as (
  select encode(extensions.hmac(
    convert_to('["grow-review-v1","tx","' || tx || '","' || day || '",100]', 'UTF8'),
    decode(decrypted_secret,'hex'), 'sha256'), 'hex') as tx_tag,
    encode(extensions.hmac(
    convert_to('["grow-review-v1","ref","' || ref || '","' || day || '",100]', 'UTF8'),
    decode(decrypted_secret,'hex'), 'sha256'), 'hex') as ref_tag
  from evidence join vault.decrypted_secrets on name='kh_grow_match_v1'
), candidates as (
  select u.received_at,
    (l.tx_tag is null or l.tx_tag=u.tx_tag) and
    (l.ref_tag is null or l.ref_tag=u.ref_tag) as agrees
  from lookup l join kh_grow_private.unassigned u
    on u.tx_tag=l.tx_tag or u.ref_tag=l.ref_tag
)
select case
  when not exists(select from lookup) then 'insufficient_evidence'
  when count(*)=0 then 'no_delivery'
  when count(*)>1 then 'ambiguous'
  when bool_and(agrees) is not true then 'conflicting_ids'
  when $1::text is null then 'reference_candidate'
  else 'transaction_candidate'
end as result, min(received_at) as first_seen, max(received_at) as last_seen
from candidates;
