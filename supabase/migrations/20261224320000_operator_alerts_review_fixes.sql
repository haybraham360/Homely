-- Fixes from the review of the operator alerts: one that couldn't be queued is tried again, a fault
-- in telling never hides the counts, and a growing problem is told once an hour, not every check.
drop function queue_operator_alert(text);
create function queue_operator_alert(p_alert text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.notifications (user_id, channel, kind, alert)
  select r.user_id, c, 'operator_alert', p_alert
    from public.user_roles r cross join unnest(array['push', 'email']::public.notification_channel[]) c
   where r.role = 'operator';
  get diagnostics n = row_count;
  return n;
-- The warning itself must never fail because of this.
exception when others then
  raise warning 'operators not told: %', sqlstate;
  return 0;
end $$;

-- Told at once when something starts, once an hour while there is more of it, and every 6 hours
-- until it is put right.
create or replace function tell_operators(p_counts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare news text;
begin
  delete from public.operator_alerts a where coalesce((p_counts ->> a.name)::bigint, 0) = 0;
  with wrong as (
    select key as name, value::bigint as times from jsonb_each_text(p_counts) where value::bigint > 0
  ), told as (
    insert into public.operator_alerts as a (name, times, told_at) select name, times, now() from wrong
    on conflict (name) do update set times = excluded.times, told_at = now()
      where a.told_at <= now() - case when excluded.times > a.times then interval '1 hour' else interval '6 hours' end
    returning a.name)
  select string_agg(name, ',' order by name) into news from told;
  update public.operator_alerts a set times = (p_counts ->> a.name)::bigint where (p_counts ->> a.name)::bigint < a.times;
  -- Nobody was told, so the next check tries again.
  if news is not null and public.queue_operator_alert(news) = 0 then
    delete from public.operator_alerts where name = any (string_to_array(news, ','));
  end if;
-- The counts matter more than telling: they must always come back.
exception when others then
  raise warning 'operators not told: %', sqlstate;
end $$;

revoke all on function queue_operator_alert(text) from public, anon, authenticated, service_role;
