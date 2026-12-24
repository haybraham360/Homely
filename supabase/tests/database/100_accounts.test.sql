-- Phase 6: saving stays and deleting an account (docs/10, Deleting an account).
-- delete_account_data() is run only by the delete-account Edge Function, with the secret key.
begin;
select plan(36);

create temp table t as
select tests.create_user('host-a@test.homely', 'Host') as host,
       tests.create_user('guest-a@test.homely', 'Ada') as guest,
       tests.create_user('booked-a@test.homely', 'Bola') as booked,
       tests.create_user('other-a@test.homely', 'Chidi') as other;
alter table t add column listing uuid, add column draft uuid, add column sample uuid, add column booking uuid,
  add column held uuid, add column past uuid, add column paused uuid, add column late uuid,
  add column other_hold uuid, add column lapsed uuid;
update t set listing = tests.create_listing(host), draft = tests.create_listing(host, 'draft'),
             sample = tests.create_listing(host), paused = tests.create_listing(host, 'paused');
update listings set is_sample = true where id = (select sample from t);
grant select on t to anon, authenticated;

-- ───────────── Saving stays ─────────────
select tests.as_user((select guest from t));
select lives_ok($$ insert into saved_listings (user_id, listing_id) values ((select guest from t), (select listing from t)) $$,
  'a guest can save a stay they can see');
select throws_ok($$ insert into saved_listings (user_id, listing_id) values ((select guest from t), (select draft from t)) $$,
  '42501', null, 'a guest cannot save a draft stay, so saving cannot probe for hidden stays');
select throws_ok($$ insert into saved_listings (user_id, listing_id) values ((select other from t), (select listing from t)) $$,
  '42501', null, 'a guest cannot save for someone else');
select tests.as_admin();
update app_settings set allow_sample_listings = false;
select tests.as_user((select guest from t));
select throws_ok($$ insert into saved_listings (user_id, listing_id) values ((select guest from t), (select sample from t)) $$,
  '42501', null, 'a sample stay cannot be saved when samples are off');
select tests.as_admin();
update app_settings set allow_sample_listings = true;
select tests.as_user((select guest from t));
select throws_ok($$ insert into saved_listings (user_id, listing_id) values ((select guest from t), (select paused from t)) $$,
  '42501', null, 'a guest cannot save a paused stay');
select tests.as_user((select other from t));
select is((select count(*)::int from saved_listings), 0, 'nobody else sees what a guest saved');
delete from saved_listings where user_id = (select guest from t);
select tests.as_admin();
select is((select count(*)::int from saved_listings where user_id = (select guest from t)), 1,
  'nobody else can remove what a guest saved');
select tests.as_anon();
select throws_ok($$ insert into saved_listings (user_id, listing_id) values ((select guest from t), (select listing from t)) $$,
  '42501', null, 'signed out cannot save');
select tests.as_admin();

-- ───────────── Who may delete ─────────────
select tests.as_user((select guest from t));
select throws_ok($$ select delete_account_data((select guest from t)) $$, '42501', null,
  'a signed-in person cannot call delete_account_data directly');
select tests.as_anon();
select throws_ok($$ select delete_account_data((select guest from t)) $$, '42501', null,
  'signed out cannot call delete_account_data');
select tests.as_admin();
select ok(has_function_privilege('service_role', 'delete_account_data(uuid)', 'execute'),
  'the delete-account function (secret key) can call it');

-- ───────────── Refusals ─────────────
update t set booking = tests.confirmed_booking((select listing from t), (select booked from t), tests.today() + 10, tests.today() + 12);
select throws_ok($$ select delete_account_data((select booked from t)) $$, 'P0001', 'has_upcoming_booking',
  'refused with an upcoming confirmed booking');
-- A paid stay whose dates have passed but which is not yet marked completed still blocks deletion.
update t set late = tests.confirmed_booking((select listing from t), (select other from t), tests.today() + 60, tests.today() + 61);
update bookings set check_in = tests.today() - 3,
       check_out = tests.today() - 2 where id = (select late from t);
select throws_ok($$ select delete_account_data((select other from t)) $$, 'P0001', 'has_upcoming_booking',
  'a paid stay not yet marked completed blocks deletion');
update bookings set status = 'completed' where id = (select late from t);
select throws_ok($$ select delete_account_data((select host from t)) $$, 'P0001', 'host_contact_support',
  'hosts are asked to contact support');
select throws_ok($$ select delete_account_data(gen_random_uuid()) $$, 'P0001', 'account_not_found',
  'an unknown person is a named error');

-- ───────────── A guest with history deletes their account ─────────────
-- A finished stay in the past, a live hold, saved stays, a push token and blocks both ways.
update t set past = tests.confirmed_booking((select listing from t), (select guest from t), tests.today() + 30, tests.today() + 31);
update bookings set status = 'completed' where id = (select past from t);
update t set held = (create_booking((select guest from t), (select listing from t), tests.today() + 40, tests.today() + 41, 1)).id;
update t set other_hold = (create_booking((select other from t), (select listing from t), tests.today() + 50, tests.today() + 51, 1)).id;
-- A hold that ran out with a payment still on its way.
update t set lapsed = (create_booking((select guest from t), (select listing from t), tests.today() + 70, tests.today() + 71, 1)).id;
update bookings set status = 'expired' where id = (select lapsed from t);
insert into payments (booking_id, reference, amount_kobo)
select id, 'test_lapsed', total_kobo from bookings where id = (select lapsed from t);
insert into push_tokens (token, user_id) values ('token-a', (select guest from t));
insert into user_blocks (blocker_id, blocked_id) values ((select guest from t), (select other from t)),
                                                       ((select other from t), (select guest from t));
update profiles set last_name = 'Okafor', phone = '+2348011111111', avatar_path = 'avatars/a.jpg'
 where id = (select guest from t);

select lives_ok($$ select delete_account_data((select guest from t)) $$, 'a guest with no upcoming stay can delete');
select is((select first_name = '' and last_name = '' and phone is null and avatar_path is null
             from profiles where id = (select guest from t)), true, 'name, phone and photo are gone');
select isnt((select deleted_at from profiles where id = (select guest from t)), null, 'the profile is marked deleted');
select is((select count(*)::int from saved_listings where user_id = (select guest from t)), 0, 'saved stays are removed');
select is((select count(*)::int from push_tokens where user_id = (select guest from t)), 0, 'push tokens are removed');
select is((select count(*)::int from user_blocks where (select guest from t) in (blocker_id, blocked_id)), 0,
  'blocks both ways are removed');
select is((select status::text from bookings where id = (select held from t)), 'cancelled', 'an unpaid hold is let go');
select is((select status::text from bookings where id = (select past from t)), 'completed', 'past bookings are kept');
select is((select count(*)::int from payments where booking_id = (select past from t)), 1, 'payment records are kept');
select is((select count(*)::int from public_profiles where id = (select guest from t)), 0,
  'the deleted person no longer appears by name anywhere');
select is((select status::text from bookings where id = (select other_hold from t)), 'held',
  'another guest''s hold on the same stay is untouched');
update profiles set deleted_at = '2026-01-01 09:00+01' where id = (select guest from t);
select lives_ok($$ select delete_account_data((select guest from t)) $$, 'deleting twice does no harm');
select is((select deleted_at from profiles where id = (select guest from t)), '2026-01-01 09:00+01'::timestamptz,
  'and keeps the time of the first deletion');
select throws_ok($$ select create_booking((select guest from t), (select listing from t), tests.today() + 80, tests.today() + 81, 1) $$,
  'P0001', 'account_not_found', 'a deleted account cannot hold a stay');
select is((select confirm_payment('test_lapsed', total_kobo, 'NGN', 'tx_lapsed', 'card') from bookings where id = (select lapsed from t)),
  'needs_refund', 'a payment that lands after deletion is refunded, not confirmed');
select is((select status::text from bookings where id = (select lapsed from t)), 'expired', 'and the stay is not booked');

-- Supabase's own sign-in log holds emails.
create function pg_temp.lines(p_who uuid) returns int language sql as $$
  select count(*)::int from auth.audit_log_entries where payload::text like '%' || p_who || '%' $$;
create temp table stays_on as select tests.create_user('stays@test.homely', 'Bola') as id;
insert into auth.audit_log_entries (id, payload, created_at)
  select gen_random_uuid(), json_build_object('action', 'login', 'actor_id', guest, 'actor_username', 'gone@test.homely'), now() from t
  union all select gen_random_uuid(), json_build_object('action', 'user_deleted', 'actor_id', gen_random_uuid(), 'traits', json_build_object('user_id', guest, 'user_email', 'gone@test.homely')), now() from t
  union all select gen_random_uuid(), json_build_object('action', 'login', 'actor_id', id), now() from stays_on
  union all select gen_random_uuid(), json_build_object('action', 'logout', 'actor_id', id), now() - interval '91 days' from stays_on;
select forget_sign_ins((select id from stays_on));
select is(pg_temp.lines((select id from stays_on)), 2, 'nobody with an account loses theirs early');
select forget_sign_ins((select guest from t));
select is(pg_temp.lines((select guest from t)), 0, 'a deleted person''s email is gone from the sign-in log');
insert into auth.audit_log_entries (id, payload, created_at) select gen_random_uuid(), json_build_object('actor_id', guest), now() from t;
update profiles set deleted_at = now() where id = (select guest from t);
select clean_up();
select is(pg_temp.lines((select guest from t)), 0, 'the daily clean-up does it again, in case that failed');
select is(pg_temp.lines((select id from stays_on)), 1, 'and drops everyone''s after 90 days');
select ok(not has_function_privilege('authenticated', 'forget_sign_ins(uuid)', 'execute')
      and not has_function_privilege('anon', 'forget_sign_ins(uuid)', 'execute'), 'the app cannot call it');

select * from finish();
rollback;
