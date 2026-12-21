-- Temporary raw capture of Grow server notifications, for one ILS 1 test payment.
-- Purpose: see exactly what Grow sends before designing the real receiver.
-- Not readable from the browser. Capped at 20 rows. Drop after the test
-- (see the teardown block at the bottom).

create table if not exists kh_grow_private.capture_log (
  id           bigserial primary key,
  received_at  timestamptz not null default now(),
  method       text,
  query        text,
  content_type text,
  headers      jsonb,
  body         text
);

alter table kh_grow_private.capture_log enable row level security;
revoke all on kh_grow_private.capture_log from anon, authenticated;

-- Insert-only entry point for the Vercel endpoint, callable with the public key.
-- It cannot read anything back; the row cap and size limit bound abuse.
create or replace function public.kh_grow_capture_v1(
  p_method text, p_query text, p_content_type text, p_headers jsonb, p_body text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from kh_grow_private.capture_log) >= 20 then
    return 'full';
  end if;
  if length(coalesce(p_body, '')) > 32768 or length(coalesce(p_headers::text, '')) > 16384 then
    return 'too_large';
  end if;
  insert into kh_grow_private.capture_log (method, query, content_type, headers, body)
  values (left(p_method, 16), left(p_query, 4096), left(p_content_type, 256), p_headers, p_body);
  return 'stored';
end;
$$;

revoke all on function public.kh_grow_capture_v1(text, text, text, jsonb, text) from public;
grant execute on function public.kh_grow_capture_v1(text, text, text, jsonb, text) to anon;

-- Teardown after the test:
-- drop function public.kh_grow_capture_v1(text, text, text, jsonb, text);
-- drop table kh_grow_private.capture_log;
