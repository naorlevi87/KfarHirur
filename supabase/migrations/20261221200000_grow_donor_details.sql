-- Keep donor contact details for the admin donor list and thank-yous
-- (name, phone, email — never card data or IP), expose them to admins only,
-- and remove the temporary raw capture used to confirm the Grow payload.

alter table kh_grow_private.donations
  add column if not exists full_name text,
  add column if not exists phone     text,
  add column if not exists email     text;

-- The 5-argument version stays until the receiver that calls the new one is
-- deployed; it is dropped in a follow-up migration.
create or replace function public.kh_grow_record_donation(
  p_webhook_key text, p_transaction_code text, p_amount numeric,
  p_payment_date text, p_page_name text,
  p_full_name text, p_phone text, p_email text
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
  insert into kh_grow_private.donations (transaction_code, amount, payment_date, full_name, phone, email)
  values (p_transaction_code, p_amount, left(p_payment_date, 20),
          nullif(left(trim(p_full_name), 200), ''),
          nullif(left(trim(p_phone), 40), ''),
          nullif(left(trim(p_email), 320), ''))
  on conflict (transaction_code) do nothing;
  return case when found then 'stored' else 'duplicate' end;
end;
$$;

revoke all on function public.kh_grow_record_donation(text, text, numeric, text, text, text, text, text) from public;
grant execute on function public.kh_grow_record_donation(text, text, numeric, text, text, text, text, text) to anon;

-- Donor list for the admin Donations page. Admins only.
create or replace function public.kh_grow_donations_admin()
returns table (received_at timestamptz, payment_date text, amount numeric,
               full_name text, phone text, email text)
language plpgsql
stable
security definer
-- get_user_role() reads user_roles unqualified, so public must be on the path.
set search_path = public
as $$
begin
  if coalesce(public.get_user_role(auth.uid()), '') <> 'admin' then
    raise exception 'access denied';
  end if;
  return query
    select d.received_at, d.payment_date, d.amount, d.full_name, d.phone, d.email
    from kh_grow_private.donations d
    order by d.received_at desc;
end;
$$;

revoke all on function public.kh_grow_donations_admin() from public;
grant execute on function public.kh_grow_donations_admin() to authenticated;

-- Temporary raw capture is no longer needed (it held full payer details).
drop function if exists public.kh_grow_capture_v1(text, text, text, jsonb, text);
drop table if exists kh_grow_private.capture_log;
