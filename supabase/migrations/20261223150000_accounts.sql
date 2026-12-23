-- Phase 6: saving stays and deleting an account (docs/07, docs/10).

-- A stay can be saved only if the person can see it, so saving can't probe for draft,
-- paused or hidden sample stays. The listings check runs with the caller's own rules.
drop policy own_saved on saved_listings;
create policy own_saved_read on saved_listings for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_saved_add on saved_listings for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from listings l where l.id = listing_id));
create policy own_saved_remove on saved_listings for delete to authenticated
  using (user_id = (select auth.uid()));

-- delete_account_data(): the database half of deleting an account (docs/10, steps 1 to 3).
-- Run only by the delete-account Edge Function with the secret key, after it has read the
-- person from their session. The function then soft-deletes the sign-in (step 4).
create function delete_account_data(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'account_not_found'; end if;
  if exists (select 1 from public.bookings where guest_id = p_user and status = 'confirmed') then
    raise exception 'has_upcoming_booking';
  end if;
  if exists (select 1 from public.listings where host_id = p_user) then
    raise exception 'host_contact_support';
  end if;

  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_user
   where guest_id = p_user and status = 'held';
  delete from public.saved_listings where user_id = p_user;
  delete from public.push_tokens where user_id = p_user;
  delete from public.user_blocks where p_user in (blocker_id, blocked_id);
  update public.profiles
     set first_name = '', last_name = '', phone = null, avatar_path = null,
         deleted_at = coalesce(deleted_at, now())
   where id = p_user;
end $$;
revoke all on function delete_account_data(uuid) from public, anon, authenticated;
grant execute on function delete_account_data(uuid) to service_role;
