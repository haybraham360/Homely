-- Crashes in the app, with nothing personal in them (docs/10, Phase 11). One row for each kind of
-- crash, counted. The app sends where in our code it happened, never what anyone typed.
create table app_crashes (
  fingerprint text primary key,
  kind        text not null,
  screen      text not null,
  app_version text not null,
  platform    text not null,
  stack       text not null,
  times       integer not null default 1,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);
alter table app_crashes enable row level security;
revoke all on app_crashes from anon, authenticated;
grant all on app_crashes to service_role;

-- Anyone may call it, since the app can crash before sign-in, so everything is checked for shape
-- and size, and only 200 an hour are taken from everybody together.
create function report_crash(p_kind text, p_screen text, p_app_version text, p_platform text, p_stack text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind is null or p_kind !~ '^[A-Za-z]{1,40}$' or p_platform is null or p_platform not in ('ios', 'android', 'web')
     or p_app_version is null or p_app_version !~ '^[0-9.]{1,20}$'
     or p_screen is null or p_screen !~ '^/[]a-z()[/_-]{0,80}$'
     or p_stack is null or p_stack !~ '^([A-Za-z0-9_$.<>?]{1,80} [A-Za-z0-9_.-]{1,60}:[0-9]{1,7}:[0-9]{1,8}(\n|$)){0,12}$' then
    raise exception 'invalid_report';
  end if;
  if not public.hit_rate_limit('crashes', 3600, 200) then return; end if;
  insert into public.app_crashes as c (fingerprint, kind, screen, app_version, platform, stack)
  values (md5(concat_ws('|', p_kind, p_app_version, p_platform, p_stack)), p_kind, p_screen, p_app_version, p_platform, p_stack)
  on conflict (fingerprint) do update set times = c.times + 1, last_seen = now(), screen = excluded.screen;
end $$;
revoke all on function report_crash(text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function report_crash(text, text, text, text, text) to anon, authenticated;

create or replace function warn_operator() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare counts jsonb;
begin
  select jsonb_build_object(
    'refunds_not_sent', count(*) filter (where status = 'requested' and created_at < now() - interval '30 minutes'),
    'refunds_needing_attention', count(*) filter (where status = 'needs_attention'),
    'refunds_unfinished', count(*) filter (where status = 'processing' and created_at < now() - interval '14 days'),
    'refunds_failed', count(*) filter (where status = 'failed'),
    'paid_out_then_cancelled', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       -- Not an agreed share: that is started only after the booking was cancelled.
       where o.status = 'paid' and b.status = 'cancelled' and b.cancelled_at > coalesce(o.started_at, o.paid_at)
         and greatest(b.cancelled_at, o.paid_at) > now() - interval '7 days'),
    'app_crashes', (select count(*) from public.app_crashes where first_seen > now() - interval '1 day'),
    'payouts_not_recorded', (select count(*) from public.payouts where started_at < now() - interval '1 day' and status <> 'paid'),
    'payouts_to_decide', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       where o.status = 'withheld' and o.note = 'booking cancelled' and o.started_at is null
         and b.total_kobo > coalesce((select sum(r.amount_kobo) from public.refunds r join public.payments y on y.id = r.payment_id
                                       where y.booking_id = b.id and r.reason = 'cancelled'), 0)))
    into counts from public.refunds;
  if exists (select 1 from jsonb_each_text(counts) c where c.value <> '0') then
    raise warning 'operator_needed %', counts;
  end if;
  return counts;
end $$;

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
  return jsonb_build_object('search_logs', logs, 'rate_limits', limits, 'push_tokens', tokens, 'job_runs', runs,
                            'notifications', told, 'push_tickets', tickets);
end $$;
