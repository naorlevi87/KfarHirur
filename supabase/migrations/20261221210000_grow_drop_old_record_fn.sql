-- The deployed receiver now calls the 8-argument kh_grow_record_donation
-- (with donor details); remove the superseded 5-argument version.
drop function if exists public.kh_grow_record_donation(text, text, numeric, text, text);
