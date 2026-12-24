-- The nightly clean-up reads the sign-in log once for everybody, not once for each deleted account,
-- and a fault there no longer undoes the rest of the night's cleaning.
create or replace function clean_up() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare logs integer; limits integer; tokens integer; runs integer; told integer; tickets integer;
begin
  delete from public.search_logs where created_at < now() - interval '90 days';
  get diagnostics logs = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics limits = row_count;
  delete from public.push_tokens where updated_at < now() - interval '90 days';
  get diagnostics tokens = row_count;
  delete from cron.job_run_details where start_time < now() - interval '7 days';
  get diagnostics runs = row_count;
  -- Kept 30 days so the same event isn't told twice, then gone.
  delete from public.notifications where created_at < now() - interval '30 days';
  get diagnostics told = row_count;
  delete from public.push_tickets where created_at < now() - interval '1 day';
  get diagnostics tickets = row_count;
  delete from public.app_crashes where last_seen < now() - interval '90 days';
  -- Supabase's own sign-in log holds email addresses. On its own, so a fault here can't undo the rest.
  begin
    delete from auth.audit_log_entries where created_at < now() - interval '90 days';
    with gone as materialized (select p.id::text as id from public.profiles p where p.deleted_at > now() - interval '91 days')
    delete from auth.audit_log_entries e
     where e.payload ->> 'actor_id' in (select id from gone) or e.payload -> 'traits' ->> 'user_id' in (select id from gone);
  exception when others then
    raise warning 'sign-in log not cleaned: %', sqlstate;
  end;
  return jsonb_build_object('search_logs', logs, 'rate_limits', limits, 'push_tokens', tokens, 'job_runs', runs,
                            'notifications', told, 'push_tickets', tickets);
end $$;
