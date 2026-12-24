-- Phase 9: push notifications and emails (docs/09). Changes are saved first; each one only adds
-- rows to a queue, and a queue that fails is ignored, so a notification can never undo a booking.

create type notification_kind as enum ('booking_confirmed', 'booking_cancelled', 'payment_refunded', 'checkin_tomorrow', 'new_message');
create type notification_channel as enum ('push', 'email');
create type notification_status as enum ('queued', 'sent', 'skipped', 'failed');

-- No link to profiles on purpose: adding a row then never waits for an account being deleted.
create table notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  channel         notification_channel not null,
  kind            notification_kind not null,
  booking_id      uuid references bookings (id) on delete cascade,
  conversation_id uuid references conversations (id) on delete cascade,
  status          notification_status not null default 'queued',
  attempts        integer not null default 0,
  claimed_at      timestamptz,
  created_at      timestamptz not null default now(),
  check (num_nonnulls(booking_id, conversation_id) = 1)
);
-- Each event is told once, however often the change is replayed.
create unique index notifications_once_idx on notifications (user_id, channel, kind, booking_id) where booking_id is not null;
-- Several messages waiting in one chat are one notification.
create unique index notifications_chat_idx on notifications (user_id, conversation_id) where conversation_id is not null and status = 'queued';
create index notifications_queue_idx on notifications (created_at) where status = 'queued';
create index notifications_conversation_idx on notifications (conversation_id);

-- What Expo said it would try to deliver, looked up about 15 minutes later.
create table push_tickets (
  id         text primary key,
  token      text not null,
  created_at timestamptz not null default now()
);

alter table notifications enable row level security;
alter table push_tickets enable row level security;
revoke all on notifications, push_tickets from anon, authenticated;
grant all on notifications, push_tickets to service_role;

-- ───────────── Queueing ─────────────
create function queue_notification(p_user uuid, p_kind public.notification_kind, p_booking uuid, p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, channel, kind, booking_id, conversation_id)
  select p_user, c, p_kind, p_booking, p_conversation
    from unnest(case when p_kind in ('new_message', 'checkin_tomorrow')
                     then array['push']::public.notification_channel[]
                     else array['push', 'email']::public.notification_channel[] end) c
  on conflict do nothing;
exception when others then
  raise warning 'notification not queued: %', sqlstate;
end $$;

create function notify_booking() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k public.notification_kind;
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then k := 'booking_confirmed';
  elsif new.status = 'cancelled' and old.status = 'confirmed' then k := 'booking_cancelled';
  else return null; end if;
  perform public.queue_notification(new.guest_id, k, new.id, null);
  perform public.queue_notification(new.host_id, k, new.id, null);
  return null;
end $$;
create trigger bookings_notify after update of status on bookings for each row execute function notify_booking();

-- Told once the money is on its way back, not when we ask for it.
create function notify_refund() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'processed' and old.status is distinct from 'processed' then
    perform public.queue_notification(b.guest_id, 'payment_refunded', b.id, null)
       from public.payments p join public.bookings b on b.id = p.booking_id where p.id = new.payment_id;
  end if;
  return null;
end $$;
create trigger refunds_notify after update of status on refunds for each row execute function notify_refund();

create function notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.queue_notification(case when c.guest_id = new.sender_id then c.host_id else c.guest_id end,
                                    'new_message', null, c.id)
     from public.conversations c where c.id = new.conversation_id;
  return null;
end $$;
create trigger messages_notify after insert on messages for each row execute function notify_message();

create function queue_checkins() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer := 0; b record;
begin
  for b in select id, guest_id, host_id from public.bookings
            where status = 'confirmed' and check_in = (now() at time zone 'Africa/Lagos')::date + 1 loop
    perform public.queue_notification(b.guest_id, 'checkin_tomorrow', b.id, null);
    perform public.queue_notification(b.host_id, 'checkin_tomorrow', b.id, null);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Asks the jobs function to send straight away, after this change is saved. The every-minute
-- schedule below picks up anything this misses.
create function send_notifications_soon() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from added) then perform public.call_jobs_function('send-notifications'); end if;
  return null;
exception when others then
  raise warning 'notifications not started: %', sqlstate;
  return null;
end $$;
create trigger notifications_send after insert on notifications
  referencing new table as added for each statement execute function send_notifications_soon();

-- ───────────── Sending ─────────────
-- Hands out work, each row to one sender at a time. One that gets no result is tried again after
-- 5 minutes, up to 5 times. News over a day old is dropped rather than sent late.
create function claim_notifications(p_limit integer) returns table (
  id uuid, channel public.notification_channel, kind public.notification_kind, booking_id uuid, conversation_id uuid,
  to_host boolean, email text, tokens text[], other_name text, stay text, code text,
  check_in date, check_out date, total_kobo bigint, refund_kobo bigint)
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set status = 'skipped'
   where n.status = 'queued' and n.created_at < now() - interval '1 day';
  update public.notifications n set status = 'failed'
   where n.status = 'queued' and n.attempts >= 5 and n.claimed_at < now() - interval '5 minutes';
  -- Deleted accounts, and messages already read.
  update public.notifications n set status = 'skipped'
   where n.status = 'queued'
     and (not exists (select 1 from public.profiles p where p.id = n.user_id and p.deleted_at is null)
          or exists (select 1 from public.conversations c where c.id = n.conversation_id
                        and case when c.guest_id = n.user_id then c.guest_read_at else c.host_read_at end >= c.last_message_at));
  return query
  with mine as (
    select q.id from public.notifications q
     where q.status = 'queued' and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
     order by q.created_at limit least(greatest(p_limit, 0), 100)
     for update skip locked
  ), taken as (
    update public.notifications n set claimed_at = now(), attempts = n.attempts + 1
      from mine where n.id = mine.id returning n.*
  )
  select t.id, t.channel, t.kind, t.booking_id, t.conversation_id,
         t.user_id = coalesce(b.host_id, c.host_id),
         case when t.channel = 'email' then (select u.email::text from auth.users u where u.id = t.user_id) end,
         case when t.channel = 'push' then coalesce((select array_agg(pt.token) from public.push_tokens pt where pt.user_id = t.user_id), '{}') end,
         (select o.first_name from public.profiles o
           where o.deleted_at is null
             and o.id = case when t.user_id = coalesce(b.host_id, c.host_id) then coalesce(b.guest_id, c.guest_id) else coalesce(b.host_id, c.host_id) end),
         l.title, b.code, b.check_in, b.check_out, b.total_kobo,
         -- Only for the guest: what goes back is between them and us.
         case when t.user_id = b.guest_id then
           (select sum(r.amount_kobo)::bigint from public.refunds r join public.payments p on p.id = r.payment_id where p.booking_id = b.id) end
    from taken t
    left join public.bookings b on b.id = t.booking_id
    left join public.conversations c on c.id = t.conversation_id
    join public.listings l on l.id = coalesce(b.listing_id, c.listing_id);
end $$;

create function finish_notification(p_id uuid, p_status public.notification_status) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set status = p_status where id = p_id and status = 'queued' and p_status <> 'queued';
$$;

-- ───────────── Phones ─────────────
-- A token belongs to one phone, so it moves to whoever signs in there last. At most 10 phones each.
create function register_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.is_live_user() then raise exception 'sign_in_required'; end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$' then raise exception 'invalid_token'; end if;
  insert into public.push_tokens (token, user_id, updated_at) values (p_token, me, now())
  on conflict (token) do update set user_id = excluded.user_id, updated_at = excluded.updated_at;
  delete from public.push_tokens where user_id = me and token not in (
    select t.token from public.push_tokens t where t.user_id = me order by t.updated_at desc, t.token limit 10);
end $$;
-- Only through the function now.
revoke insert, update on push_tokens from authenticated;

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
  return jsonb_build_object('search_logs', logs, 'rate_limits', limits, 'push_tokens', tokens, 'job_runs', runs,
                            'notifications', told, 'push_tickets', tickets);
end $$;

revoke all on function queue_notification(uuid, notification_kind, uuid, uuid), notify_booking(), notify_refund(),
  notify_message(), queue_checkins(), send_notifications_soon(), claim_notifications(integer),
  finish_notification(uuid, notification_status), register_push_token(text) from public, anon, authenticated, service_role;
grant execute on function claim_notifications(integer), finish_notification(uuid, notification_status) to service_role;
grant execute on function register_push_token(text) to authenticated;

select cron.schedule('send-notifications', '* * * * *', $$select public.call_jobs_function('send-notifications')$$);
select cron.schedule('queue-checkins', '0 9 * * *', 'select public.queue_checkins()');   -- 10:00 Lagos
