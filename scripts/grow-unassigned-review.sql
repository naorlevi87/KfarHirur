-- Trusted operator only. Bind independently checked values from the Grow
-- report filtered to the confirmed fundraising page, never the HTTP payload.
-- $1 transactionId or NULL. $2 is a one-key JSON object containing only
-- "מספר אישור אשראי" as text. Never supply the transaction reference or
-- the whole ledger row. Do not strip leading zeros.
-- $3 payment day in Israel, $4 page, $5 agorot, $6 ISO currency,
-- $7 confirmed settled and not reversed, $8 exactly one matching ledger row.
with input as (
  select $2::text::jsonb as obj, $2::text::jsonb->>'מספר אישור אשראי' as approval
), evidence as (
  select $1::text as tx, approval as ref, to_char($3::date,'YYYY-MM-DD') as day from input
  where $4::text='3228720' and $5::int=100 and $6::text='ILS'
    and $7::boolean is true and $8::boolean is true and $3::date is not null
    and jsonb_typeof(obj->'מספר אישור אשראי')='string'
    and obj=jsonb_build_object('מספר אישור אשראי', approval)
    and approval ~ '^[A-Za-z0-9-]{1,40}$'
    and ($1::text is null or $1::text ~ '^[1-9][0-9]{0,19}$')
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
    (l.ref_tag is not distinct from u.ref_tag) as agrees
  from lookup l join kh_grow_private.unassigned u
    on u.tx_tag=l.tx_tag or u.ref_tag=l.ref_tag
)
select case
  when not exists(select from lookup) then 'insufficient_evidence'
  when count(*)=0 then 'no_delivery'
  when count(*)>1 then 'ambiguous'
  when bool_and(agrees) is not true then 'conflicting_ids'
  when $1::text is null then 'approval_candidate'
  else 'transaction_candidate'
end as result, min(received_at) as first_seen, max(received_at) as last_seen
from candidates;
