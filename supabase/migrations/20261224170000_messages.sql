-- Phase 9: chat (docs/09).

-- Live updates. Each reader gets only what the read_messages rule lets them read.
alter publication supabase_realtime add table messages;

-- docs/09: order by created_at, then id.
drop index messages_conversation_idx;
create index messages_conversation_idx on messages (conversation_id, created_at, id);
create index conversations_guest_idx on conversations (guest_id, last_message_at desc);
create index conversations_host_idx on conversations (host_id, last_message_at desc);

-- 30 messages a minute per person. A refused message is rolled back with its count, so only
-- messages that were sent count.
create function limit_messages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.hit_rate_limit('message:' || new.sender_id, 60, 30) then
    raise exception 'too_many_messages';
  end if;
  return new;
end $$;
create trigger messages_limit before insert on messages
  for each row execute function limit_messages();

create function limit_reports() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.hit_rate_limit('report:' || new.reporter_id, 86400, 20) then
    raise exception 'too_many_reports';
  end if;
  return new;
end $$;
create trigger reports_limit before insert on reports
  for each row execute function limit_reports();

-- Two messages can finish in the other order from the one they started in: never move back.
create or replace function on_new_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations c
     set last_message_at = greatest(c.last_message_at, new.created_at),
         guest_read_at = case when c.guest_id = new.sender_id then greatest(c.guest_read_at, new.created_at) else c.guest_read_at end,
         host_read_at  = case when c.host_id  = new.sender_id then greatest(c.host_read_at, new.created_at) else c.host_read_at end
   where c.id = new.conversation_id;
  return new;
end $$;

-- No messages when either person blocked the other, either account is deleted, or the stay is a
-- sample and samples are off (always so in production).
create or replace function can_message(p_conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.conversations c
      join public.listings l on l.id = c.listing_id
      join public.profiles g on g.id = c.guest_id and g.deleted_at is null
      join public.profiles h on h.id = c.host_id and h.deleted_at is null
     where c.id = p_conversation and auth.uid() in (c.guest_id, c.host_id)
       and (not l.is_sample or (select allow_sample_listings from public.app_settings))
       and not exists (select 1 from public.user_blocks b
                        where (b.blocker_id, b.blocked_id) in ((c.guest_id, c.host_id), (c.host_id, c.guest_id))));
$$;

-- Opens the guest's chat about a stay. A chat that exists, or a stay they have booked, opens even
-- if the host has since paused the stay.
create or replace function start_conversation(p_listing uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); h uuid; cid uuid;
begin
  if me is null or not public.is_live_user() then raise exception 'sign_in_required'; end if;
  select l.host_id into h
    from public.listings l
    join public.profiles p on p.id = l.host_id and p.deleted_at is null
   where l.id = p_listing
     and (not l.is_sample or (select allow_sample_listings from public.app_settings))
     and (l.status = 'published'
          or exists (select 1 from public.conversations c where c.listing_id = l.id and c.guest_id = me)
          or exists (select 1 from public.bookings b where b.listing_id = l.id and b.guest_id = me and b.confirmed_at is not null));
  if h is null then raise exception 'listing_unavailable'; end if;
  if h = me then raise exception 'own_listing'; end if;
  select id into cid from public.conversations where listing_id = p_listing and guest_id = me;
  if cid is not null then return cid; end if;
  if exists (select 1 from public.user_blocks b where (b.blocker_id, b.blocked_id) in ((me, h), (h, me))) then
    raise exception 'cannot_message';
  end if;
  if not public.hit_rate_limit('conversation:' || me, 3600, 20) then raise exception 'too_many_messages'; end if;
  insert into public.conversations (listing_id, guest_id, host_id) values (p_listing, me, h)
  on conflict (listing_id, guest_id) do update set listing_id = excluded.listing_id returning id into cid;
  return cid;
end $$;

-- The caller's chats for the Messages list and the top of a chat. Works for paused stays and
-- deleted people, which the tables' own rules hide. A chat nobody has written in shows only to
-- the guest who opened it. other_first_name is null for a deleted account.
create function my_conversations(p_conversation uuid default null)
returns table (id uuid, listing_id uuid, listing_title text, listing_area text, i_am_host boolean,
               other_id uuid, other_first_name text, last_message_at timestamptz, last_body text,
               last_is_mine boolean, unread integer, i_blocked boolean, can_send boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, l.id, l.title, p.name, c.host_id = me.id,
         o.id, case when o.deleted_at is null then o.first_name end, c.last_message_at, m.body,
         m.sender_id = me.id,
         (select count(*)::integer from (
            select 1 from public.messages u
             where u.conversation_id = c.id and u.sender_id <> me.id
               and u.created_at > case when c.guest_id = me.id then c.guest_read_at else c.host_read_at end
             limit 100) newer),
         exists (select 1 from public.user_blocks b where b.blocker_id = me.id and b.blocked_id = o.id),
         public.can_message(c.id)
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

revoke all on function limit_messages(), limit_reports(), my_conversations(uuid) from public, anon, authenticated;
grant execute on function my_conversations(uuid) to authenticated;
