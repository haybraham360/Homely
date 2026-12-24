-- Phase 12: warnings reach a person, not only a log (docs/12). Operators are told by push and email,
-- through the same queue as everything else. Also three small points from the last Phase 11 reviews.

-- ───────────── Telling operators ─────────────
-- The names of what is wrong, such as 'payments_stuck'. Never a person, an amount or a booking.
alter table notifications add column alert text;
alter table notifications drop constraint notifications_check;
alter table notifications add constraint notifications_about_one_thing check (num_nonnulls(booking_id, conversation_id, alert) = 1);

create function queue_operator_alert(p_alert text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, channel, kind, alert)
  select r.user_id, c, 'operator_alert', p_alert
    from public.user_roles r cross join unnest(array['push', 'email']::public.notification_channel[]) c
   where r.role = 'operator';
-- The warning itself must never fail because of this.
exception when others then
  raise warning 'operators not told: %', sqlstate;
end $$;

-- What operators have been told, so the check every 15 minutes doesn't repeat itself.
create table operator_alerts (
  name    text primary key,
  times   bigint not null,
  told_at timestamptz not null
);
alter table operator_alerts enable row level security;
revoke all on operator_alerts from anon, authenticated;
grant all on operator_alerts to service_role;

-- Told when something starts, when there is more of it, and every 6 hours until it is put right.
create function tell_operators(p_counts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare news text;
begin
  delete from public.operator_alerts a where coalesce((p_counts ->> a.name)::bigint, 0) = 0;
  with wrong as (
    select key as name, value::bigint as times from jsonb_each_text(p_counts) where value::bigint > 0
  ), told as (
    insert into public.operator_alerts as a (name, times, told_at) select name, times, now() from wrong
    on conflict (name) do update set times = excluded.times, told_at = now()
      where excluded.times > a.times or a.told_at <= now() - interval '6 hours'
    returning a.name)
  select string_agg(name, ',' order by name) into news from told;
  update public.operator_alerts a set times = (p_counts ->> a.name)::bigint where (p_counts ->> a.name)::bigint < a.times;
  if news is not null then perform public.queue_operator_alert(news); end if;
end $$;

create or replace function warn_operator() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare counts jsonb;
begin
  select jsonb_build_object(
    'refunds_not_sent', count(*) filter (where status = 'requested' and created_at < now() - interval '30 minutes'),
    'refunds_needing_attention', count(*) filter (where status = 'needs_attention'),
    'refunds_unfinished', count(*) filter (where status = 'processing' and created_at < now() - interval '14 days'),
    'refunds_failed', count(*) filter (where status = 'failed'),
    -- Paystack says paid, and we have no paid record: a failing webhook, a wrong amount or an unknown reference.
    'payments_stuck', (select count(distinct coalesce(e.payload #>> '{data,reference}', e.body_sha256)) from public.payment_events e
       where e.event = 'charge.success' and e.handled_note is null and e.created_at < now() - interval '30 minutes'
         and not exists (select 1 from public.payments p where p.reference = e.payload #>> '{data,reference}' and (p.status = 'succeeded' or p.settled_by_hand_at is not null))),
    'payments_not_checked', (select count(*) from public.payments
       where status = 'initialized' and settled_by_hand_at is null and created_at between now() - interval '3 days' and now() - interval '40 minutes'
         and coalesce(answered_at, created_at) < now() - case when created_at > now() - interval '1 day' then interval '40 minutes' else interval '2 hours' end),
    -- Without both, no job that needs our server ever runs.
    'jobs_not_set_up', case when exists (select 1 from public.bookings)
       then 2 - (select count(*) from vault.decrypted_secrets where name in ('jobs_url', 'jobs_secret') and decrypted_secret <> '') else 0 end,
    'paid_out_then_cancelled', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       -- Not an agreed share: that is started only after the booking was cancelled.
       where o.status = 'paid' and b.status = 'cancelled' and b.cancelled_at > o.started_at
         and greatest(b.cancelled_at, o.paid_at) > now() - interval '7 days'),
    'payouts_not_recorded', (select count(*) from public.payouts where started_at < now() - interval '1 day' and status <> 'paid'),
    'payouts_to_decide', (select count(*) from public.payouts o
       where o.status = 'withheld' and o.decided_at is null and o.started_at is null and public.payout_limit(o.booking_id) > 0))
    into counts from public.refunds;
  if exists (select 1 from jsonb_each_text(counts) c where c.value <> '0') then
    raise warning 'operator_needed %', counts;
  end if;
  perform public.tell_operators(counts);
  return counts;
end $$;

create or replace function warn_crashes() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  select count(*) into n from public.app_crashes where first_seen > now() - interval '1 day';
  if n > 0 then
    raise warning 'app_crashes %', n;
    perform public.queue_operator_alert('app_crashes');
  end if;
  if exists (select 1 from public.rate_limits where window_start > now() - interval '1 day'
              and ((bucket = 'crashes-new' and hits > 20) or (bucket = 'crashes' and hits > 5000))) then
    raise warning 'app_crashes_dropped'; end if;
  return n;
end $$;

drop function claim_notifications(integer);
create function claim_notifications(p_limit integer) returns table (
  id uuid, channel public.notification_channel, kind public.notification_kind, booking_id uuid, conversation_id uuid,
  to_host boolean, email text, tokens text[], other_name text, stay text, code text,
  check_in date, check_out date, total_kobo bigint, refund_kobo bigint, extra_payment boolean, alert text)
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set status = 'skipped'
   where n.status = 'queued' and n.created_at < now() - interval '1 day';
  update public.notifications n set status = 'failed'
   where n.status = 'queued' and n.attempts >= 5 and n.claimed_at < now() - interval '5 minutes';
  update public.notifications n set status = 'skipped'
   where n.status = 'queued'
     and (-- Someone who no longer works with us.
          (n.alert is not null and not exists (select 1 from public.user_roles r where r.user_id = n.user_id and r.role = 'operator'))
          -- Deleted accounts.
          or not exists (select 1 from public.profiles p where p.id = n.user_id and p.deleted_at is null)
          -- Messages already read, or between people where one has blocked the other.
          or (n.conversation_id is not null and not exists (
                select 1 from public.conversations c join public.messages m on m.conversation_id = c.id
                 where c.id = n.conversation_id and m.sender_id <> n.user_id
                   and m.created_at > case when c.guest_id = n.user_id then c.guest_read_at else c.host_read_at end
                   and not exists (select 1 from public.user_blocks k
                                    where (k.blocker_id, k.blocked_id) in ((c.guest_id, c.host_id), (c.host_id, c.guest_id)))))
          -- An unanswered one, when a newer message in the same chat has its own.
          or (n.conversation_id is not null and n.claimed_at < now() - interval '5 minutes' and exists (
                select 1 from public.notifications o
                 where o.user_id = n.user_id and o.conversation_id = n.conversation_id
                   and o.status = 'queued' and o.claimed_at is null))
          -- Bookings cancelled since, and "tomorrow" once it no longer is.
          or (n.kind in ('booking_confirmed', 'checkin_tomorrow') and not exists (
                select 1 from public.bookings b
                 where b.id = n.booking_id and b.status = 'confirmed'
                   and (n.kind <> 'checkin_tomorrow' or b.check_in = (now() at time zone 'Africa/Lagos')::date + 1))));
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
         coalesce(t.user_id = coalesce(b.host_id, c.host_id), false),
         case when t.channel = 'email' then (select u.email::text from auth.users u where u.id = t.user_id) end,
         case when t.channel = 'push' then coalesce((select array_agg(pt.token) from public.push_tokens pt where pt.user_id = t.user_id), '{}') end,
         (select o.first_name from public.profiles o
           where o.deleted_at is null
             and o.id = case when t.user_id = coalesce(b.host_id, c.host_id) then coalesce(b.guest_id, c.guest_id) else coalesce(b.host_id, c.host_id) end),
         l.title, b.code, b.check_in, b.check_out, b.total_kobo,
         -- Only for the guest: what goes back is between them and us. A cancellation counts only
         -- its own refund, not an extra payment that was going back anyway.
         case when t.user_id = b.guest_id then
           case when t.refund_id is not null then r.amount_kobo
                else (select sum(x.amount_kobo)::bigint from public.refunds x join public.payments p on p.id = x.payment_id
                       where p.booking_id = b.id and x.reason = 'cancelled') end end,
         -- The booking was given, so a payment that couldn't be used was a second one.
         coalesce(r.reason = 'booking_not_available' and b.confirmed_at is not null, false), t.alert
    from taken t
    left join public.bookings b on b.id = t.booking_id
    left join public.refunds r on r.id = t.refund_id
    left join public.conversations c on c.id = t.conversation_id
    left join public.listings l on l.id = coalesce(b.listing_id, c.listing_id);
end $$;

-- ───────────── From the last Phase 11 reviews ─────────────
create or replace function report_crash(p_kind text, p_screen text, p_app_version text, p_platform text, p_stack text) returns void
language plpgsql security definer set search_path = '' as $$
declare print text;
begin
  if p_kind is null or p_kind !~ '^[A-Za-z]{1,40}$' or p_platform is null or p_platform not in ('ios', 'android', 'web')
     or p_app_version is null or p_app_version !~ '^[0-9.]{1,20}$'
     or p_screen is null or p_screen !~ '^/[]a-z()[/_-]{0,80}$'
     or p_stack is null or p_stack !~ '^([A-Za-z_$.<?][A-Za-z0-9_$.<>?]{0,79} [A-Za-z0-9_.-]{1,60}:[0-9]{1,7}:[0-9]{1,8}(\n|$)){0,12}$' then
    raise exception 'invalid_report';
  end if;
  print := md5(concat_ws('|', p_kind, p_app_version, p_platform, p_stack));
  -- Repeats of a known crash are always cheap. New ones: 20 an hour from everybody, 500 in all.
  if public.hit_rate_limit('crashes', 3600, 5000) then
    update public.app_crashes set times = times + 1, last_seen = now(), screen = p_screen where fingerprint = print;
    if found then return; end if;
    if not public.hit_rate_limit('crashes-new', 3600, 20) then return; end if;
    -- Full: the one not seen for longest makes room, but a new one stays a day, so we're told of it.
    if (select count(*) from public.app_crashes) >= 500 then
      delete from public.app_crashes where fingerprint = (select fingerprint from public.app_crashes order by first_seen > now() - interval '1 day', last_seen limit 1);
    end if;
    insert into public.app_crashes as c (fingerprint, kind, screen, app_version, platform, stack)
    values (print, p_kind, p_screen, p_app_version, p_platform, p_stack)
    on conflict (fingerprint) do update set times = c.times + 1, last_seen = now();
  end if;
end $$;

drop function settle_payment_by_hand(text, text);
create function settle_payment_by_hand(p_reference text, p_note text, p_never_reported boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; known boolean;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'note_missing'; end if;
  select * into pay from public.payments where reference = trim(p_reference) for update;
  known := found;
  -- It became a booking or a refund of ours: nothing to do by hand.
  if pay.status = 'succeeded' then raise exception 'payment_already_recorded'; end if;
  -- A guest could still pay a payment Paystack never told us about, so a wrong reference is caught here.
  if known and not p_never_reported and not exists (select 1 from public.payment_events
       where event = 'charge.success' and payload #>> '{data,reference}' = pay.reference) then raise exception 'payment_not_reported'; end if;
  if known then update public.payments set settled_by_hand_at = coalesce(settled_by_hand_at, now()) where id = pay.id; end if;
  update public.payment_events set handled_note = trim(p_note)
   where event = 'charge.success' and coalesce(payload #>> '{data,reference}', body_sha256) = trim(p_reference);
  if not found and not known then raise exception 'payment_not_found'; end if;
end $$;

revoke all on function queue_operator_alert(text), tell_operators(jsonb), claim_notifications(integer),
  settle_payment_by_hand(text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function claim_notifications(integer), settle_payment_by_hand(text, text, boolean) to service_role;
