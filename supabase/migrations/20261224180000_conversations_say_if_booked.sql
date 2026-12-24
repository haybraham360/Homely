-- Phase 9: my_conversations() also says whether the guest has booked this stay, because the
-- warnings about paying outside Homely are for before a booking (docs/09).
drop function my_conversations(uuid);
create function my_conversations(p_conversation uuid default null)
returns table (id uuid, listing_id uuid, listing_title text, listing_area text, i_am_host boolean,
               other_id uuid, other_first_name text, last_message_at timestamptz, last_body text,
               last_is_mine boolean, unread integer, i_blocked boolean, can_send boolean, booked boolean)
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

revoke all on function my_conversations(uuid) from public, anon, authenticated;
grant execute on function my_conversations(uuid) to authenticated;
