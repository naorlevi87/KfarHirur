-- One campaign only. No binding or trial identifier is inferred at install.
create table kh_grow_private.campaign (
  singleton boolean primary key default true check (singleton),
  binding text not null check (binding ~ '^[0-9a-f]{64}$'),
  checkout text not null check (checkout ~ '^https://pay[.]grow[.]link/[A-Za-z0-9_-]{1,200}$'),
  trial_tag text not null check (trial_tag ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default false,
  published boolean not null default false,
  check (not published or enabled)
);
create table kh_grow_private.settled (
  transaction_tag text primary key check (transaction_tag ~ '^[0-9a-f]{64}$'),
  net_agorot bigint not null check (net_agorot between 0 and 999999999999),
  payment_day date not null check (payment_day between date '2000-01-01' and date '2099-12-31')
);
alter table kh_grow_private.campaign enable row level security;
alter table kh_grow_private.settled enable row level security;
revoke all on kh_grow_private.campaign, kh_grow_private.settled
  from public, anon, authenticated, service_role, kh_grow_ingest;

-- Rebinding existing payments to another checkout or exclusion is never an update.
create function kh_grow_private.keep_scope_v1() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'A new campaign needs a separate ledger';
end $$;
revoke all on function kh_grow_private.keep_scope_v1() from public, anon, authenticated, service_role;
create trigger keep_grow_scope before delete or update of binding,checkout,trial_tag
  on kh_grow_private.campaign for each row execute function kh_grow_private.keep_scope_v1();

-- The internal MAC authenticates the site writer only, not a Grow notification.
create function kh_grow_gateway.settle_v1(message text, mac text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  e jsonb;
  trial text;
  paid_day date;
  amount bigint;
  previous kh_grow_private.settled%rowtype;
begin
  if message is null or octet_length(message)>768 or mac is null or mac !~ '^[a-f0-9]{64}$' then
    return 'denied';
  end if;
  if not exists (select from kh_grow_private.campaign where singleton and enabled) then
    return 'disabled';
  end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='kh_grow_writer_v1';
  if secret is null or extensions.digest(extensions.hmac(message,secret,'sha256'),'sha256')
      is distinct from extensions.digest(decode(mac,'hex'),'sha256') then return 'denied'; end if;
  e := message::jsonb;
  if jsonb_typeof(e) <> 'object' or e - array['aud','binding','tx','day','minor','state','iat'] <> '{}'::jsonb
      or e->>'aud' is distinct from 'kh-settled-v1'
      or coalesce(e->>'iat','') !~ '^[0-9]{10}$'
      or coalesce(e->>'tx','') !~ '^[a-f0-9]{64}$'
      or coalesce(e->>'day','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      or coalesce(e->>'minor','') !~ '^[0-9]{1,12}$'
      or coalesce(e->>'state','') not in ('paid','partial-refund','reversed')
      or jsonb_typeof(e->'minor') is distinct from 'number' then return 'denied'; end if;
  amount := (e->>'minor')::bigint;
  paid_day := (e->>'day')::date;
  if abs(extract(epoch from clock_timestamp()) - (e->>'iat')::bigint)>60
    or (amount=0) <> (e->>'state'='reversed')
    or paid_day > (now() at time zone 'Asia/Jerusalem')::date then return 'denied'; end if;
  if not exists (select from kh_grow_private.writer_control
    where singleton and not allow_pending and not allow_unassigned for share) then return 'disabled'; end if;
  select trial_tag into trial from kh_grow_private.campaign
    where singleton and enabled and binding=e->>'binding' for share;
  if not found then return 'disabled'; end if;
  if trial=e->>'tx' then return 'excluded'; end if;
  insert into kh_grow_private.settled(transaction_tag,net_agorot,payment_day)
    values(e->>'tx',amount,paid_day) on conflict do nothing;
  if found then return 'stored'; end if;
  select * into strict previous from kh_grow_private.settled where transaction_tag=e->>'tx' for update;
  if previous.payment_day<>paid_day then return 'conflict'; end if;
  if previous.net_agorot=amount then return 'duplicate'; end if;
  if e->>'state'='paid' or previous.net_agorot<amount then return 'conflict'; end if;
  update kh_grow_private.settled set net_agorot=amount where transaction_tag=e->>'tx';
  return 'reduced';
exception when invalid_datetime_format or datetime_field_overflow then return 'denied';
end $$;
revoke all on function kh_grow_gateway.settle_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function kh_grow_gateway.settle_v1(text,text) to anon;
create function public.kh_grow_settle_v1(message text, mac text)
returns text language sql volatile security invoker set search_path = '' as $$
  select kh_grow_gateway.settle_v1(message,mac)
$$;
revoke all on function public.kh_grow_settle_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function public.kh_grow_settle_v1(text,text) to anon;

-- A missing binding, unpublished campaign or empty ledger yields NULL.
create function kh_grow_gateway.total_v1(expected_checkout text)
returns bigint language sql stable security definer set search_path = '' as $$
  select sum(s.net_agorot)::bigint from kh_grow_private.campaign c
    join kh_grow_private.settled s on s.transaction_tag<>c.trial_tag
    where c.singleton and c.enabled and c.published and c.checkout=expected_checkout
$$;
revoke all on function kh_grow_gateway.total_v1(text) from public, anon, authenticated, service_role;
grant usage on schema kh_grow_gateway to authenticated;
grant execute on function kh_grow_gateway.total_v1(text) to anon, authenticated;
create function public.kh_grow_total_v1(expected_checkout text)
returns bigint language sql stable security invoker set search_path = '' as $$
  select kh_grow_gateway.total_v1(expected_checkout)
$$;
revoke all on function public.kh_grow_total_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.kh_grow_total_v1(text) to anon, authenticated;
notify pgrst, 'reload schema';
