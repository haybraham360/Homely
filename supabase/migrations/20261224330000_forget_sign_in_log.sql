-- Deleting an account left the person's email in Supabase's own sign-in log. It goes too, straight
-- after the sign-in is deleted (that adds a line itself), and daily in case that step failed.
-- Everyone else's lines are kept 90 days.
create function forget_sign_ins(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.audit_log_entries e
   where p_user::text in (e.payload ->> 'actor_id', e.payload -> 'traits' ->> 'user_id')
     and exists (select 1 from public.profiles p where p.id = p_user and p.deleted_at is not null);
$$;
revoke all on function forget_sign_ins(uuid) from public, anon, authenticated, service_role;
grant execute on function forget_sign_ins(uuid) to service_role;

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
  -- Supabase's own sign-in log holds email addresses.
  delete from auth.audit_log_entries where created_at < now() - interval '90 days';
  perform public.forget_sign_ins(p.id) from public.profiles p where p.deleted_at > now() - interval '91 days';
  return jsonb_build_object('search_logs', logs, 'rate_limits', limits, 'push_tokens', tokens, 'job_runs', runs,
                            'notifications', told, 'push_tickets', tickets);
end $$;
