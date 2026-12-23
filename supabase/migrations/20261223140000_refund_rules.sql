-- refund_rules(): the refund numbers the stay page shows for the chosen dates (docs/07, docs/08).
-- app_settings stays closed to the app; this returns only the three numbers cancel_booking() uses,
-- so what a guest is told and what they get back come from the same place.
create or replace function refund_rules()
returns table (full_refund_days integer, partial_refund_days integer, partial_refund_bps integer)
language sql stable security definer set search_path = '' as $$
  select s.full_refund_days, s.partial_refund_days, s.partial_refund_bps from public.app_settings s;
$$;
revoke all on function refund_rules() from public, anon, authenticated;
grant execute on function refund_rules() to anon, authenticated, service_role;
