-- Shared helpers for the database tests. Runs first (files run in name order) and is kept
-- until 999_cleanup.test.sql drops it, so later files can use it. Never in a migration.
begin;
select plan(1);

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

-- A person with a profile (made by the on_auth_user_created trigger).
create or replace function tests.create_user(p_email text, p_first_name text default 'Test')
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values (new_id, p_email, 'authenticated', 'authenticated', jsonb_build_object('first_name', p_first_name));
  return new_id;
end $$;

create or replace function tests.add_role(p_user uuid, p_role public.user_role)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_roles (user_id, role) values (p_user, p_role) on conflict do nothing;
$$;

-- Act as a signed-in person, or as someone signed out, until tests.as_admin().
create or replace function tests.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function tests.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
end $$;

create or replace function tests.as_admin() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end $$;

-- Lagos "today", which is what bookings and refunds count from.
create or replace function tests.today() returns date language sql stable as $$
  select (now() at time zone 'Africa/Lagos')::date;
$$;

-- A test area of our own, so tests don't depend on the seed.
create or replace function tests.ensure_places() returns void language sql security definer set search_path = '' as $$
  insert into public.places (slug, name, kind, parent_slug, lat, lng) values
    ('test-state', 'Test State', 'state', null, 6.5, 3.4),
    ('test-area', 'Test Area', 'area', 'test-state', 6.45, 3.47)
  on conflict (slug) do nothing;
  insert into public.tags (slug, label, kind) values ('test_pool', 'Test pool', 'amenity')
  on conflict (slug) do nothing;
$$;

-- A published, real (not sample) stay: ₦50,000 a night, ₦10,000 cleaning, up to 4 guests.
create or replace function tests.create_listing(p_host uuid, p_status public.listing_status default 'published')
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  perform tests.ensure_places();
  insert into public.listings (host_id, title, description, property_type, area_slug, public_lat, public_lng,
                               max_guests, bedrooms, beds, bathrooms, nightly_price_kobo, cleaning_fee_kobo,
                               status, is_sample)
  values (p_host, 'Test stay for database tests', repeat('A calm place used only by the database tests. ', 2),
          'apartment', 'test-area', 6.45, 3.47, 4, 2, 2, 1, 5000000, 1000000, p_status, false)
  returning id into new_id;
  insert into public.listing_private (listing_id, address, contact_phone)
  values (new_id, 'Test address', '+2348000000000');
  return new_id;
end $$;

-- A confirmed booking, made the way the Edge Functions will: hold, payment row, confirm.
create or replace function tests.confirmed_booking(p_listing uuid, p_guest uuid, p_in date, p_out date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b public.bookings; ref text := 'test_' || gen_random_uuid();
begin
  b := public.create_booking(p_guest, p_listing, p_in, p_out, 1);
  insert into public.payments (booking_id, reference, amount_kobo) values (b.id, ref, b.total_kobo);
  if public.confirm_payment(ref, b.total_kobo, 'NGN', 'tx_' || ref, 'card') <> 'confirmed' then
    raise exception 'test booking was not confirmed';
  end if;
  return b.id;
end $$;

-- Signed-in and signed-out test roles may only switch identity and read the date.
-- The helpers that create people, roles, stays and bookings run as postgres only.
revoke execute on all functions in schema tests from public, anon, authenticated;
grant execute on function tests.as_user(uuid), tests.as_anon(), tests.as_admin(), tests.today()
  to anon, authenticated;

select pass('test helpers are ready');
select * from finish();
commit;
