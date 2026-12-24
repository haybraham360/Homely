-- Phase 9: fixes from the database, payments and security reviews of chat and notifications.

-- ───────────── Refunds: each one told once, with its own amount ─────────────
-- A guest who paid twice and then cancels gets two refunds on one booking.
alter table notifications add column refund_id uuid references refunds (id) on delete cascade,
  add check (refund_id is null or kind = 'payment_refunded');
drop index notifications_once_idx;
create unique index notifications_once_idx on notifications (user_id, channel, kind, booking_id)
  where booking_id is not null and refund_id is null;
create unique index notifications_refund_idx on notifications (refund_id, user_id, channel) where refund_id is not null;
create index notifications_booking_idx on notifications (booking_id);

-- A message written while an earlier push is on its way gets a push of its own.
drop index notifications_chat_idx;
create unique index notifications_chat_idx on notifications (user_id, conversation_id)
  where conversation_id is not null and status = 'queued' and claimed_at is null;

-- Everyone an event concerns in one insert, so sending is started once, not once each.
drop function queue_notification(uuid, notification_kind, uuid, uuid);
create function queue_notification(p_users uuid[], p_kind public.notification_kind, p_booking uuid, p_conversation uuid,
                                   p_refund uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, channel, kind, booking_id, conversation_id, refund_id)
  select u, c, p_kind, p_booking, p_conversation, p_refund
    from unnest(p_users) u,
         unnest(case when p_kind = 'new_message' then array['push']::public.notification_channel[]
                     else array['push', 'email']::public.notification_channel[] end) c
  on conflict do nothing;
exception when others then
  raise warning 'notification not queued: %', sqlstate;
end $$;

create or replace function notify_booking() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k public.notification_kind;
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then k := 'booking_confirmed';
  elsif new.status = 'cancelled' and old.status = 'confirmed' then k := 'booking_cancelled';
  else return null; end if;
  perform public.queue_notification(array[new.guest_id, new.host_id], k, new.id, null);
  return null;
end $$;

create or replace function notify_refund() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'processed' and old.status is distinct from 'processed' then
    perform public.queue_notification(array[b.guest_id], 'payment_refunded', b.id, null, new.id)
       from public.payments p join public.bookings b on b.id = p.booking_id where p.id = new.payment_id;
  end if;
  return null;
end $$;

create or replace function notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.queue_notification(array[case when c.guest_id = new.sender_id then c.host_id else c.guest_id end],
                                    'new_message', null, c.id)
     from public.conversations c where c.id = new.conversation_id;
  return null;
end $$;

create or replace function queue_checkins() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with due as (
    select id, guest_id, host_id from public.bookings
     where status = 'confirmed' and check_in = (now() at time zone 'Africa/Lagos')::date + 1
  ), told as (
    insert into public.notifications (user_id, channel, kind, booking_id)
    select u, 'push', 'checkin_tomorrow', d.id from due d, unnest(array[d.guest_id, d.host_id]) u
    on conflict do nothing
  )
  select count(*) into n from due;
  return n;
end $$;

-- ───────────── Handing out: only what is still true ─────────────
drop function claim_notifications(integer);
create function claim_notifications(p_limit integer) returns table (
  id uuid, channel public.notification_channel, kind public.notification_kind, booking_id uuid, conversation_id uuid,
  to_host boolean, email text, tokens text[], other_name text, stay text, code text,
  check_in date, check_out date, total_kobo bigint, refund_kobo bigint, extra_payment boolean)
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set status = 'skipped'
   where n.status = 'queued' and n.created_at < now() - interval '1 day';
  update public.notifications n set status = 'failed'
   where n.status = 'queued' and n.attempts >= 5 and n.claimed_at < now() - interval '5 minutes';
  update public.notifications n set status = 'skipped'
   where n.status = 'queued'
     and (-- Deleted accounts.
          not exists (select 1 from public.profiles p where p.id = n.user_id and p.deleted_at is null)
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
         t.user_id = coalesce(b.host_id, c.host_id),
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
         coalesce(r.reason = 'booking_not_available' and b.confirmed_at is not null, false)
    from taken t
    left join public.bookings b on b.id = t.booking_id
    left join public.refunds r on r.id = t.refund_id
    left join public.conversations c on c.id = t.conversation_id
    join public.listings l on l.id = coalesce(b.listing_id, c.listing_id);
end $$;

-- ───────────── Phones ─────────────
create or replace function register_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  -- Held until this finishes, so a deletion running now waits, then removes this phone too.
  perform 1 from public.profiles where id = me and deleted_at is null for share;
  if not found then raise exception 'sign_in_required'; end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$' then raise exception 'invalid_token'; end if;
  insert into public.push_tokens (token, user_id, updated_at) values (p_token, me, now())
  on conflict (token) do update set user_id = excluded.user_id, updated_at = excluded.updated_at;
  delete from public.push_tokens where user_id = me and token not in (
    select t.token from public.push_tokens t where t.user_id = me order by t.updated_at desc, t.token limit 10);
end $$;

-- For a phone nobody is signed in on any more, so it works signed out. Knowing the token is the
-- proof: only that phone and this server have it. It never says whether there was one.
create function release_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token;
$$;

create or replace function delete_account_data(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.listings
   where id in (select listing_id from public.bookings where guest_id = p_user and status = 'held')
   order by id for update;
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'account_not_found'; end if;
  if exists (select 1 from public.listings where host_id = p_user) then raise exception 'host_contact_support'; end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_user
   where guest_id = p_user and status = 'held';
  delete from public.saved_listings where user_id = p_user;
  delete from public.push_tickets where token in (select t.token from public.push_tokens t where t.user_id = p_user);
  delete from public.push_tokens where user_id = p_user;
  delete from public.notifications where user_id = p_user;
  delete from public.user_blocks where p_user in (blocker_id, blocked_id);
  update public.profiles set first_name = '', last_name = '', phone = null, avatar_path = null,
         deleted_at = coalesce(deleted_at, now())
   where id = p_user;
  -- Any confirmed booking blocks deletion, including one whose dates have passed but which
  -- complete_stays() has not marked completed yet. Raising undoes everything above.
  if exists (select 1 from public.bookings where guest_id = p_user and status = 'confirmed') then
    raise exception 'has_upcoming_booking';
  end if;
end $$;

-- ───────────── Names ─────────────
-- One line only: a name is shown to other people inside Homely's own messages.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, first_name)
  values (new.id, left(regexp_replace(coalesce(new.raw_user_meta_data ->> 'first_name', ''), '[[:cntrl:]\u2028\u2029]+', ' ', 'g'), 60));
  return new;
end $$;
update profiles set first_name = regexp_replace(first_name, '[[:cntrl:]\u2028\u2029]+', ' ', 'g'),
                    last_name  = regexp_replace(last_name,  '[[:cntrl:]\u2028\u2029]+', ' ', 'g')
 where first_name || last_name ~ '[[:cntrl:]\u2028\u2029]';
alter table profiles add constraint profiles_names_one_line check (first_name || last_name !~ '[[:cntrl:]\u2028\u2029]');

-- ───────────── The guest starts a chat (docs/09) ─────────────
-- Until something is written, the host can neither find the chat nor write in it.
create function chat_started(p_conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.messages m where m.conversation_id = p_conversation);
$$;
drop policy read_conversations on conversations;
create policy read_conversations on conversations for select to authenticated
  using (guest_id = (select auth.uid()) or (host_id = (select auth.uid()) and chat_started(id)));
create or replace function can_message(p_conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.conversations c
      join public.listings l on l.id = c.listing_id
      join public.profiles g on g.id = c.guest_id and g.deleted_at is null
      join public.profiles h on h.id = c.host_id and h.deleted_at is null
     where c.id = p_conversation
       and (c.guest_id = auth.uid() or (c.host_id = auth.uid() and public.chat_started(c.id)))
       and (not l.is_sample or (select allow_sample_listings from public.app_settings))
       and not exists (select 1 from public.user_blocks b
                        where (b.blocker_id, b.blocked_id) in ((c.guest_id, c.host_id), (c.host_id, c.guest_id))));
$$;

revoke all on function queue_notification(uuid[], notification_kind, uuid, uuid, uuid), claim_notifications(integer),
  release_push_token(text), chat_started(uuid) from public, anon, authenticated, service_role;
grant execute on function claim_notifications(integer) to service_role;
grant execute on function release_push_token(text) to anon, authenticated;
grant execute on function chat_started(uuid) to authenticated;
