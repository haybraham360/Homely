-- Phase 9: fixes from the database review of chat.

-- Spaces used to not count towards the limit, so a message could be megabytes long.
alter table messages drop constraint messages_body_check,
  add constraint messages_body_check check (length(body) <= 2000 and body ~ '\S');

-- Limits are checked after the access rule and the duplicate check. Before, a stranger could tell
-- whether someone was at their limit, and a retry of a delivered message could be refused.
drop trigger messages_limit on messages;
create trigger messages_1_limit after insert on messages for each row execute function limit_messages();
drop trigger reports_limit on reports;
create trigger reports_limit after insert on reports for each row execute function limit_reports();

-- Read up to the last message the person was shown, never to "now": another may be on its way.
drop function mark_read(uuid);
create function mark_read(p_conversation uuid, p_seen uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversations c
     set guest_read_at = case when c.guest_id = auth.uid() then greatest(c.guest_read_at, m.created_at) else c.guest_read_at end,
         host_read_at  = case when c.host_id  = auth.uid() then greatest(c.host_read_at,  m.created_at) else c.host_read_at end
    from public.messages m
   where c.id = p_conversation and auth.uid() in (c.guest_id, c.host_id)
     and m.id = p_seen and m.conversation_id = c.id;
$$;
revoke all on function mark_read(uuid, uuid) from public, anon, authenticated;
grant execute on function mark_read(uuid, uuid) to authenticated;

-- For the same reason, sending no longer marks the chat read. Your own messages never count.
create or replace function on_new_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations c set last_message_at = greatest(c.last_message_at, new.created_at)
   where c.id = new.conversation_id;
  return new;
end $$;

-- Chats are read through my_conversations(). Directly, a host could see who opened a chat without
-- writing, and both could see when the other last read it.
revoke select on conversations from authenticated;
grant select (id) on conversations to authenticated;
create or replace view public_profiles with (security_barrier) as
  select p.id, p.first_name, p.avatar_path
    from profiles p
   where p.deleted_at is null
     and (p.id = auth.uid()
          or exists (select 1 from user_roles r where r.user_id = p.id and r.role = 'host')
          or exists (select 1 from conversations c
                      where p.id in (c.guest_id, c.host_id) and auth.uid() in (c.guest_id, c.host_id)
                        and (c.guest_id = auth.uid() or exists (select 1 from messages m where m.conversation_id = c.id))));

-- Deletes are sent live to everyone without checking who may read them. Only new messages go out.
alter publication supabase_realtime set (publish = 'insert');

-- Only the start of the last message: the list is read again after every message.
create or replace function my_conversations(p_conversation uuid default null)
returns table (id uuid, listing_id uuid, listing_title text, listing_area text, i_am_host boolean,
               other_id uuid, other_first_name text, last_message_at timestamptz, last_body text,
               last_is_mine boolean, unread integer, i_blocked boolean, can_send boolean, booked boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, l.id, l.title, p.name, c.host_id = me.id,
         o.id, case when o.deleted_at is null then o.first_name end, c.last_message_at, left(m.body, 120),
         m.sender_id = me.id,
         (select count(*)::integer from (
            select 1 from public.messages u
             where u.conversation_id = c.id and u.sender_id <> me.id
               and u.created_at > case when c.guest_id = me.id then c.guest_read_at else c.host_read_at end
             limit 100) newer),
         exists (select 1 from public.user_blocks b where b.blocker_id = me.id and b.blocked_id = o.id),
         public.can_message(c.id),
         exists (select 1 from public.bookings b where b.listing_id = c.listing_id and b.guest_id = c.guest_id
                    and b.status in ('confirmed', 'completed'))
    from (select auth.uid() as id) me
    join public.conversations c on me.id in (c.guest_id, c.host_id)
    join public.listings l on l.id = c.listing_id
    join public.places p on p.slug = l.area_slug
    join public.profiles o on o.id = case when c.guest_id = me.id then c.host_id else c.guest_id end
    left join lateral (select x.body, x.sender_id from public.messages x where x.conversation_id = c.id
                        order by x.created_at desc, x.id desc limit 1) m on true
   where (p_conversation is null or c.id = p_conversation)
     and (m.body is not null or (p_conversation is not null and c.guest_id = me.id))
   order by c.last_message_at desc, c.id
   limit 200;
$$;


-- A push is dropped once nothing from the other person is unread.
create or replace function claim_notifications(p_limit integer) returns table (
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
          or (n.conversation_id is not null and not exists (
                select 1 from public.conversations c join public.messages m on m.conversation_id = c.id
                 where c.id = n.conversation_id and m.sender_id <> n.user_id
                   and m.created_at > case when c.guest_id = n.user_id then c.guest_read_at else c.host_read_at end)));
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

