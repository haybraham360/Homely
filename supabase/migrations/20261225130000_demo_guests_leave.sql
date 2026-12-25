-- The online demo looks after itself (docs/13, 25 December reviews): one visitor can't book out
-- every stay, an old payment page stops working, and guests' details don't stay for good.

-- As before, with one more refusal: a guest may pay for at most 3 stays.
create or replace function start_demo_payment(p_reference text, p_amount_kobo bigint, p_callback_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  guest uuid;
begin
  select b.guest_id into guest
    from public.payments p
    join public.bookings b on b.id = p.booking_id
    join public.listings l on l.id = b.listing_id
   where p.reference = p_reference and p.status = 'initialized' and l.is_sample
     and (select allow_sample_listings from public.app_settings);
  if guest is null then
    raise exception 'demo_refused';
  end if;
  if (select count(*) from public.bookings b
       where b.guest_id = guest and b.status in ('confirmed', 'completed')
         and exists (select 1 from auth.users u where u.id = guest and u.is_anonymous)) >= 3 then
    raise exception 'demo_refused';
  end if;
  insert into public.demo_payments (reference, amount_kobo, callback_url)
  values (p_reference, p_amount_kobo, p_callback_url);
end $$;

-- As before, but only on the day it was started: our jobs stop reading a payment back after that.
create or replace function answer_demo_payment(p_reference text, p_paid boolean) returns text
language sql security definer set search_path = '' as $$
  update public.demo_payments
     set status = case when status = 'success' or p_paid then 'success' else 'failed' end
   where reference = p_reference and created_at > now() - interval '1 day'
  returning status;
$$;

-- Removes guests without an email two days after they came, with all they left: nobody can sign
-- in to those accounts again. Does nothing in a project without sample stays, and skips anyone
-- with a real stay, a real payment or a stay of their own.
create function tidy_demo_guests() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  leaving uuid[];
  their_bookings uuid[];
  their_payments text[];
begin
  if not (select allow_sample_listings from public.app_settings) then
    return 0;
  end if;
  select coalesce(array_agg(u.id), '{}') into leaving
    from auth.users u
   where u.is_anonymous and coalesce(u.email, '') = '' and u.created_at < now() - interval '2 days'
     and not exists (select 1 from public.listings l where l.host_id = u.id)
     and not exists (select 1 from public.user_roles r where r.user_id = u.id)
     and not exists (
       select 1 from public.bookings b
         join public.listings l on l.id = b.listing_id
         left join public.payments p on p.booking_id = b.id
        where b.guest_id = u.id
          and (not l.is_sample or (p.status <> 'initialized' and not exists (
                select 1 from public.demo_payments d where d.reference = p.reference))));
  select coalesce(array_agg(id), '{}') into their_bookings
    from public.bookings where guest_id = any (leaving);
  select coalesce(array_agg(reference), '{}') into their_payments
    from public.payments where booking_id = any (their_bookings);

  delete from public.reports r
   where r.reporter_id = any (leaving)
      or r.conversation_id in (select id from public.conversations where guest_id = any (leaving));
  delete from public.conversations where guest_id = any (leaving);
  delete from public.demo_refunds where reference = any (their_payments);
  delete from public.demo_payments where reference = any (their_payments);
  delete from public.refunds r using public.payments p
   where p.id = r.payment_id and p.reference = any (their_payments);
  delete from public.payouts where booking_id = any (their_bookings);
  delete from public.payments where reference = any (their_payments);
  delete from public.bookings where id = any (their_bookings);
  delete from auth.users where id = any (leaving);
  return coalesce(array_length(leaving, 1), 0);
end $$;
revoke all on function tidy_demo_guests() from public, anon, authenticated, service_role;

select cron.schedule('tidy-demo-guests', '15 2 * * *', 'select public.tidy_demo_guests()');
