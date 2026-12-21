-- Fundraising donations received from Grow's "update after transaction" webhook.
-- Only the amount, date and Grow's transaction code are kept — no payer details.
-- The expected webhook key lives in kh_grow_private.settings (set outside git):
--   insert into kh_grow_private.settings (key, value) values ('webhook_key', '<key from Grow>')
--   on conflict (key) do update set value = excluded.value;

create table if not exists kh_grow_private.settings (
  key   text primary key,
  value text not null
);

create table if not exists kh_grow_private.donations (
  transaction_code text primary key,
  amount           numeric(12,2) not null check (amount > 0),
  payment_date     text,
  received_at      timestamptz not null default now()
);

alter table kh_grow_private.settings  enable row level security;
alter table kh_grow_private.donations enable row level security;
revoke all on kh_grow_private.settings, kh_grow_private.donations from anon, authenticated;

-- Called by /api/grow/webhook with the public key. Grow sends no signature, so the
-- webhook key in the body is the proof of origin. Duplicate deliveries are no-ops.
create or replace function public.kh_grow_record_donation(
  p_webhook_key text, p_transaction_code text, p_amount numeric,
  p_payment_date text, p_page_name text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected text;
begin
  select value into v_expected from kh_grow_private.settings where key = 'webhook_key';
  if v_expected is null or p_webhook_key is distinct from v_expected then
    return 'unauthorized';
  end if;
  -- Account-wide webhook: only the fundraising page counts.
  if p_page_name is distinct from 'גיוס המונים' then
    return 'ignored';
  end if;
  if p_transaction_code is null or length(p_transaction_code) = 0 or length(p_transaction_code) > 200
     or p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    return 'invalid';
  end if;
  insert into kh_grow_private.donations (transaction_code, amount, payment_date)
  values (p_transaction_code, p_amount, left(p_payment_date, 20))
  on conflict (transaction_code) do nothing;
  return case when found then 'stored' else 'duplicate' end;
end;
$$;

-- Public total for the fundraising progress bar. Exposes only the sum.
create or replace function public.kh_grow_donation_total()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(amount), 0) from kh_grow_private.donations;
$$;

revoke all on function public.kh_grow_record_donation(text, text, numeric, text, text) from public;
revoke all on function public.kh_grow_donation_total() from public;
grant execute on function public.kh_grow_record_donation(text, text, numeric, text, text) to anon;
grant execute on function public.kh_grow_donation_total() to anon, authenticated;
