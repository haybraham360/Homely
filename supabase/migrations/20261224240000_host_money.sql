-- What a host is owed and has been paid, added up here and never in the app (docs/07, Hosting).
create function host_money() returns table (due_kobo bigint, paid_kobo bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_kobo) filter (where status = 'due'), 0)::bigint,
         coalesce(sum(amount_kobo) filter (where status = 'paid'), 0)::bigint
    from public.payouts where host_id = (select auth.uid());
$$;
revoke all on function host_money() from public, anon, authenticated, service_role;
grant execute on function host_money() to authenticated;
