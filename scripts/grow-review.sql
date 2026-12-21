-- Operator-only SELECT. Bind values from an independently opened Grow ledger.
-- $1 is the decimal transactionId as text, $2 the page ID, $3 amount in
-- agorot, $4 ISO currency, $5 explicitly confirmed paid and not reversed.
-- Do not use callback data as the ledger. No public function or write access.
with evidence as (
  select $1::text as tx_id, $2::text as page, $3::integer as agorot,
         $4::text as currency, $5::boolean as paid
), lookup as (
  select encode(extensions.hmac(
    convert_to('["grow-v1","3228720","tx","' || e.tx_id || '"]', 'UTF8'),
    decode(s.decrypted_secret,'hex'), 'sha256'), 'hex') as tx_tag
  from evidence e
  join vault.decrypted_secrets s on s.name='kh_grow_match_v1'
  where e.tx_id ~ '^[1-9][0-9]{0,19}$' and e.page='3228720'
    and e.agorot=100 and e.currency='ILS' and e.paid is true
)
select case
  when not exists (select from lookup) then 'insufficient_evidence'
  when count(*)=0 then 'no_delivery'
  when count(*)=1 then 'candidate'
  else 'multiple_candidates'
end as result, min(p.received_at) as first_seen, max(p.received_at) as last_seen
from kh_grow_private.pending p join lookup l on p.transaction_tag=l.tx_tag
where p.page_id=3228720;
