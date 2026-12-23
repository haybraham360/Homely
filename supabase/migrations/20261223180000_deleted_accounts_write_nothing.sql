-- Phase 6 security review: a deleted account's sign-in stays valid to the database until it runs
-- out (up to an hour), so every write policy now also asks whether the account is still live.
-- Without this, an old token could put a name, phone or saved stay back after deletion.
-- Phase 9 tables that gain write policies need the same check.

create function is_live_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and deleted_at is null);
$$;
revoke all on function is_live_user() from public, anon;
grant execute on function is_live_user() to authenticated, service_role;

drop policy own_profile_update on profiles;
create policy own_profile_update on profiles for update to authenticated
  using (id = (select auth.uid()) and (select is_live_user()))
  with check (id = (select auth.uid()) and (select is_live_user()));

drop policy own_saved_add on saved_listings;
create policy own_saved_add on saved_listings for insert to authenticated
  with check (user_id = (select auth.uid()) and (select is_live_user())
              and exists (select 1 from listings l where l.id = saved_listings.listing_id));

drop policy own_push on push_tokens;
create policy own_push on push_tokens for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select is_live_user()));

drop policy own_user_blocks on user_blocks;
create policy own_user_blocks on user_blocks for all to authenticated
  using (blocker_id = (select auth.uid()))
  with check (blocker_id = (select auth.uid()) and (select is_live_user()));

drop policy send_report on reports;
create policy send_report on reports for insert to authenticated with check (
  reporter_id = (select auth.uid()) and (select is_live_user())
  and ((listing_id is not null and exists (select 1 from listings l where l.id = reports.listing_id))
       or (conversation_id is not null and exists (select 1 from conversations c where c.id = reports.conversation_id))));

drop policy send_message on messages;
create policy send_message on messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and (select is_live_user()) and can_message(conversation_id));
