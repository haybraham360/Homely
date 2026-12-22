-- Homely database schema, version 1. Copied from docs/reference/schema.sql in Phase 1.
-- Applied migrations are never edited. Change the database only through new migrations.
-- Differences from the reference file are listed in docs/13-decisions.md.
-- Money is always bigint kobo (1 naira = 100 kobo). Stay dates are half-open: [check_in, check_out).

-- Supabase keeps extensions out of the public schema.
create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ───────────── Types ─────────────
create type user_role       as enum ('host', 'operator');
create type place_kind      as enum ('state', 'city', 'zone', 'area', 'landmark');
create type tag_kind        as enum ('amenity', 'vibe');
create type property_type   as enum ('apartment', 'house', 'duplex', 'studio', 'penthouse', 'villa', 'guesthouse', 'hotel_room');
create type listing_status  as enum ('draft', 'published', 'paused');
create type booking_status  as enum ('held', 'confirmed', 'completed', 'expired', 'cancelled');
create type payment_status  as enum ('initialized', 'succeeded', 'failed');
create type refund_status   as enum ('requested', 'processing', 'needs_attention', 'processed', 'failed');
create type payout_status   as enum ('due', 'paid', 'withheld');

-- ───────────── Configuration ─────────────
create table app_settings (
  id                       boolean primary key default true check (id),
  allow_sample_listings    boolean not null default false,  -- true in development only
  bookings_enabled         boolean not null default true,   -- emergency stop
  service_fee_bps          integer not null default 1000 check (service_fee_bps between 0 and 5000),
  hold_minutes             integer not null default 15 check (hold_minutes between 5 and 60),
  full_refund_days         integer not null default 5,
  partial_refund_days      integer not null default 2,
  partial_refund_bps       integer not null default 5000 check (partial_refund_bps between 0 and 10000)
);
insert into app_settings default values;

-- ───────────── People ─────────────
create table profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  first_name  text not null default '' check (length(first_name) <= 60),
  last_name   text not null default '' check (length(last_name) <= 60),
  phone       text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  avatar_path text,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now()
);

-- Separate table on purpose: users may edit their profile but never their role.
create table user_roles (
  user_id uuid not null references profiles (id) on delete cascade,
  role    user_role not null,
  primary key (user_id, role)
);

create function handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, first_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'first_name', ''), 60));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

create function is_operator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'operator');
$$;

-- ───────────── Places, tags, calendar ─────────────
create table places (
  slug        text primary key check (slug ~ '^[a-z0-9-]+$'),
  name        text not null,
  kind        place_kind not null,
  parent_slug text references places (slug),
  aliases     text[] not null default '{}',   -- lower case, no accents
  lat         double precision not null,
  lng         double precision not null,
  radius_km   numeric not null default 5
);

create table tags (
  slug     text primary key check (slug ~ '^[a-z0-9_]+$'),
  label    text not null,
  kind     tag_kind not null,
  synonyms text[] not null default '{}'
);

create table calendar_events (
  slug         text not null,
  year         integer not null,
  name         text not null,
  aliases      text[] not null default '{}',
  starts_on    date not null,
  ends_on      date not null check (ends_on > starts_on),
  is_tentative boolean not null default false,  -- true for moon-sighted holidays
  primary key (slug, year)
);

create table tax_rules (
  id          uuid primary key default gen_random_uuid(),
  place_slug  text not null references places (slug),
  name        text not null,
  rate_bps    integer not null check (rate_bps between 0 and 5000),
  is_active   boolean not null default false   -- turn on only after an accountant confirms
);

-- ───────────── Listings ─────────────
create table listings (
  id                  uuid primary key default gen_random_uuid(),
  external_ref        text unique,             -- stable id from the import file
  host_id             uuid not null references profiles (id),
  title               text not null check (length(title) between 5 and 80),
  description         text not null check (length(description) between 40 and 2000),
  property_type       property_type not null,
  area_slug           text not null references places (slug),
  public_lat          double precision not null, -- deliberately approximate, see docs/10
  public_lng          double precision not null,
  max_guests          integer not null check (max_guests between 1 and 30),
  bedrooms            integer not null check (bedrooms between 0 and 15),
  beds                integer not null check (beds between 1 and 40),
  bathrooms           integer not null check (bathrooms between 1 and 20),
  nightly_price_kobo  bigint not null check (nightly_price_kobo > 0),
  cleaning_fee_kobo   bigint not null default 0 check (cleaning_fee_kobo >= 0),
  min_nights          integer not null default 1 check (min_nights >= 1),
  max_nights          integer not null default 28 check (max_nights between 1 and 90),
  tags                text[] not null default '{}',
  pets_allowed        boolean not null default false,
  events_allowed      boolean not null default false,
  smoking_allowed     boolean not null default false,
  check_in_time       time not null default '14:00',
  check_out_time      time not null default '11:00',
  status              listing_status not null default 'draft',
  is_sample           boolean not null default false,
  search_text         tsvector generated always as (
                        to_tsvector('english'::regconfig, title || ' ' || description)) stored,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (min_nights <= max_nights)
);
create index listings_area_idx   on listings (area_slug) where status = 'published';
create index listings_tags_idx   on listings using gin (tags);
create index listings_text_idx   on listings using gin (search_text);
create index listings_host_idx   on listings (host_id);

create function check_listing_tags() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from unnest(new.tags) t where not exists (select 1 from public.tags where slug = t)) then
    raise exception 'unknown_tag';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger listings_check_tags before insert or update on listings
  for each row execute function check_listing_tags();

create table listing_private (
  listing_id          uuid primary key references listings (id) on delete cascade,
  address             text not null,
  exact_lat           double precision,
  exact_lng           double precision,
  access_instructions text not null default '',
  contact_phone       text not null
);

create table listing_photos (
  id         uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings (id) on delete cascade,
  path       text not null,
  alt        text not null,
  position   integer not null default 0,
  unique (listing_id, position)
);

create table listing_blocks (
  id         uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings (id) on delete cascade,
  blocked    daterange not null check (not isempty(blocked)),
  note       text,
  exclude using gist (listing_id with =, blocked with &&)
);

create table saved_listings (
  user_id    uuid not null references profiles (id) on delete cascade,
  listing_id uuid not null references listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- ───────────── Bookings and money ─────────────
create table bookings (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique default upper(encode(extensions.gen_random_bytes(4), 'hex')),
  listing_id         uuid not null references listings (id),
  guest_id           uuid not null references profiles (id),
  host_id            uuid not null references profiles (id),
  check_in           date not null,
  check_out          date not null,
  stay               daterange generated always as (daterange(check_in, check_out, '[)')) stored,
  guests             integer not null check (guests > 0),
  status             booking_status not null default 'held',
  hold_expires_at    timestamptz not null,
  nightly_price_kobo bigint not null,
  subtotal_kobo      bigint not null,
  cleaning_fee_kobo  bigint not null,
  service_fee_kobo   bigint not null,
  tax_kobo           bigint not null default 0,
  total_kobo         bigint not null check (total_kobo > 0),
  confirmed_at       timestamptz,
  cancelled_at       timestamptz,
  cancelled_by       uuid references profiles (id),
  created_at         timestamptz not null default now(),
  check (check_out > check_in),
  check (total_kobo = subtotal_kobo + cleaning_fee_kobo + service_fee_kobo + tax_kobo),
  -- The database itself makes double booking impossible.
  constraint bookings_no_overlap exclude using gist (listing_id with =, stay with &&)
    where (status in ('held', 'confirmed'))
);
create index bookings_guest_idx on bookings (guest_id, check_in);
create index bookings_host_idx  on bookings (host_id, check_in);

create table payments (
  id                      uuid primary key default gen_random_uuid(),
  booking_id              uuid not null references bookings (id),
  reference               text not null unique,
  amount_kobo             bigint not null check (amount_kobo > 0),
  status                  payment_status not null default 'initialized',
  provider_transaction_id text,
  channel                 text,
  paid_at                 timestamptz,
  created_at              timestamptz not null default now()
);
create index payments_booking_idx on payments (booking_id);

create table payment_events (
  body_sha256  text primary key,      -- same body twice = same event
  event        text not null,
  payload      jsonb not null,
  processed_at timestamptz,
  created_at   timestamptz not null default now()
);

create table refunds (
  id          uuid primary key default gen_random_uuid(),
  payment_id  uuid not null references payments (id),
  amount_kobo bigint not null check (amount_kobo > 0),
  reason      text not null,
  status      refund_status not null default 'requested',
  provider_id text,   -- our refund id is sent to Paystack as its reference
  created_at  timestamptz not null default now(),
  unique (payment_id, reason)
);

create table payouts (
  booking_id  uuid primary key references bookings (id),
  host_id     uuid not null references profiles (id),
  amount_kobo bigint not null check (amount_kobo >= 0),
  status      payout_status not null default 'due',
  paid_at     timestamptz,
  note        text
);

-- ───────────── Messaging ─────────────
create table conversations (
  id              uuid primary key default gen_random_uuid(),
  listing_id      uuid not null references listings (id),
  guest_id        uuid not null references profiles (id),
  host_id         uuid not null references profiles (id),
  last_message_at timestamptz not null default now(),
  guest_read_at   timestamptz not null default now(),
  host_read_at    timestamptz not null default now(),
  unique (listing_id, guest_id),
  check (guest_id <> host_id)
);

create table messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations (id) on delete cascade,
  sender_id       uuid not null references profiles (id),
  body            text not null check (length(trim(body)) between 1 and 2000),
  created_at      timestamptz not null default now()
);
create index messages_conversation_idx on messages (conversation_id, created_at);

create table user_blocks (
  blocker_id uuid not null references profiles (id) on delete cascade,
  blocked_id uuid not null references profiles (id) on delete cascade,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid not null references profiles (id),
  listing_id      uuid references listings (id),
  conversation_id uuid references conversations (id),
  reason          text not null check (length(reason) between 3 and 1000),
  resolved_at     timestamptz,
  created_at      timestamptz not null default now(),
  check (num_nonnulls(listing_id, conversation_id) = 1)
);

create function on_new_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations c
     set last_message_at = new.created_at,
         guest_read_at = case when c.guest_id = new.sender_id then new.created_at else c.guest_read_at end,
         host_read_at  = case when c.host_id  = new.sender_id then new.created_at else c.host_read_at end
   where c.id = new.conversation_id;
  return new;
end $$;
create trigger messages_after_insert after insert on messages
  for each row execute function on_new_message();

-- ───────────── Operations ─────────────
create table push_tokens (
  token      text primary key,
  user_id    uuid not null references profiles (id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table search_logs (
  id            uuid primary key default gen_random_uuid(),
  query         text not null,
  parsed        jsonb,
  result_count  integer,
  used_fallback boolean not null default false,
  latency_ms    integer,
  created_at    timestamptz not null default now()   -- no user id on purpose; delete after 90 days
);

create table rate_limits (
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (bucket, window_start)
);

-- ───────────── Functions: search ─────────────
create function place_and_children(p_slugs text[]) returns setof text
language sql stable security definer set search_path = '' as $$
  with recursive tree as (
    select slug from public.places where slug = any (p_slugs)
    union
    select p.slug from public.places p join tree t on p.parent_slug = t.slug
  ) select slug from tree;
$$;

create function km_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

create function is_available(p_listing uuid, p_in date, p_out date) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
           select 1 from public.bookings b
            where b.listing_id = p_listing
              and b.stay && daterange(p_in, p_out, '[)')
              and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > now())))
     and not exists (
           select 1 from public.listing_blocks k
            where k.listing_id = p_listing and k.blocked && daterange(p_in, p_out, '[)'));
$$;

-- Sum of active tax rates for an area and everything above it.
create function tax_rate_bps(p_area text) returns integer
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select slug, parent_slug from public.places where slug = p_area
    union all select p.slug, p.parent_slug from public.places p join up on p.slug = up.parent_slug)
  select coalesce(sum(t.rate_bps), 0)::int from public.tax_rules t join up on up.slug = t.place_slug where t.is_active;
$$;

-- p is ResolvedFilters from docs/reference/search-contract.ts, as JSON.
-- Missing or null keys mean "no filter".
create function search_listings(p jsonb, p_limit integer default 20, p_offset integer default 0)
returns table (
  id uuid, title text, property_type property_type, area_slug text, area_name text,
  public_lat double precision, public_lng double precision,
  max_guests integer, bedrooms integer, beds integer, bathrooms integer,
  nightly_price_kobo bigint, cleaning_fee_kobo bigint, tags text[],
  total_kobo bigint, photo_path text, photo_alt text, matched_vibes integer, distance_km double precision, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with f as (
    select
      array(select jsonb_array_elements_text(coalesce(nullif(p -> 'place_slugs', 'null'), '[]')))          as places,
      array(select jsonb_array_elements_text(coalesce(nullif(p -> 'excluded_place_slugs', 'null'), '[]'))) as not_places,
      array(select jsonb_array_elements_text(coalesce(nullif(p -> 'property_types', 'null'), '[]')))       as types,
      array(select jsonb_array_elements_text(coalesce(nullif(p -> 'amenities', 'null'), '[]')))            as amenities,
      array(select jsonb_array_elements_text(coalesce(nullif(p -> 'vibes', 'null'), '[]')))                as vibes,
      p ->> 'near_slug'                         as near_slug,
      (p ->> 'check_in')::date                  as d_in,
      (p ->> 'check_out')::date                 as d_out,
      (p ->> 'window_from')::date               as w_from,
      (p ->> 'window_to')::date                 as w_to,
      coalesce((p ->> 'check_out')::date - (p ->> 'check_in')::date, (p ->> 'nights')::int) as stay_nights,
      coalesce((p ->> 'nights')::int, 1)        as nights,
      (p ->> 'guests')::int                     as guests,
      (p ->> 'bedrooms_min')::int               as bedrooms,
      (p ->> 'beds_min')::int                   as beds,
      (p ->> 'bathrooms_min')::int              as bathrooms,
      (p ->> 'nightly_min_kobo')::bigint        as price_min,
      (p ->> 'nightly_max_kobo')::bigint        as price_max,
      (p ->> 'total_max_kobo')::bigint          as total_max,
      nullif(p -> 'bounds', 'null')             as box,
      coalesce((p ->> 'pets')::boolean, false)    as pets,
      coalesce((p ->> 'events')::boolean, false)  as events,
      coalesce((p ->> 'smoking')::boolean, false) as smoking,
      nullif(trim(p ->> 'keywords'), '')        as keywords,
      coalesce(p ->> 'sort', 'relevance')       as sort
  ), s as (select allow_sample_listings, service_fee_bps from public.app_settings),
  matches as (
    select l.*, a.name as place_name,
           (select count(*)::int from unnest(f.vibes) v where v = any (l.tags)) as vibe_hits,
           case when f.keywords is null then 0
                else ts_rank(l.search_text, plainto_tsquery('english', f.keywords)) end as text_rank,
           case when n.slug is null then null
                else public.km_between(n.lat, n.lng, l.public_lat, l.public_lng) end as km,
           abs(l.bedrooms - coalesce(f.bedrooms, l.bedrooms)) as extra_bedrooms,
           f.sort, c.total
      from public.listings l
      cross join f cross join s
      join public.places a on a.slug = l.area_slug
      left join public.places n on n.slug = f.near_slug
      -- Same sums as quote_booking(). A test must keep the two equal.
      cross join lateral (select l.nightly_price_kobo * f.stay_nights + l.cleaning_fee_kobo as base) x
      cross join lateral (select (x.base + round(x.base * s.service_fee_bps / 10000.0)
                                         + round(x.base * public.tax_rate_bps(l.area_slug) / 10000.0))::bigint as total) c
     where l.status = 'published'
       and (not l.is_sample or s.allow_sample_listings)
       and (f.places = '{}'     or l.area_slug in (select public.place_and_children(f.places)))
       and (f.not_places = '{}' or l.area_slug not in (select public.place_and_children(f.not_places)))
       and (n.slug is null or public.km_between(n.lat, n.lng, l.public_lat, l.public_lng) <= n.radius_km)
       and (f.types = '{}'      or l.property_type::text = any (f.types))
       and l.tags @> f.amenities
       and (f.guests is null    or l.max_guests >= f.guests)
       and (f.bedrooms is null  or l.bedrooms  >= f.bedrooms)
       and (f.beds is null      or l.beds      >= f.beds)
       and (f.bathrooms is null or l.bathrooms >= f.bathrooms)
       and (f.price_min is null or l.nightly_price_kobo >= f.price_min)
       and (f.price_max is null or l.nightly_price_kobo <= f.price_max)
       and (f.total_max is null or c.total is null or c.total <= f.total_max)
       and (f.box is null or (l.public_lat between (f.box ->> 'south')::float8 and (f.box ->> 'north')::float8
                          and l.public_lng between (f.box ->> 'west')::float8  and (f.box ->> 'east')::float8))
       and (not f.pets    or l.pets_allowed)
       and (not f.events  or l.events_allowed)
       and (not f.smoking or l.smoking_allowed)
       and (f.d_in is null or f.d_out is null or (
              (f.d_out - f.d_in) between l.min_nights and l.max_nights
              and public.is_available(l.id, f.d_in, f.d_out)))
       and (f.d_in is not null or f.w_from is null or f.w_to is null or (
              f.nights between l.min_nights and l.max_nights
              and exists (select 1 from generate_series(0, (f.w_to - f.w_from) - f.nights) g
                           where public.is_available(l.id, f.w_from + g, f.w_from + g + f.nights))))
  )
  select m.id, m.title, m.property_type, m.area_slug, m.place_name, m.public_lat, m.public_lng,
         m.max_guests, m.bedrooms, m.beds, m.bathrooms, m.nightly_price_kobo, m.cleaning_fee_kobo, m.tags, m.total,
         ph.path, ph.alt, m.vibe_hits, m.km, count(*) over ()
    from matches m
    left join lateral (select path, alt from public.listing_photos where listing_id = m.id order by position limit 1) ph on true
   order by case when m.sort = 'price_low'  then m.nightly_price_kobo end asc,
            case when m.sort = 'price_high' then m.nightly_price_kobo end desc,
            m.vibe_hits desc, m.text_rank desc, m.extra_bedrooms asc, m.km asc nulls last, m.created_at desc, m.id
   limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
$$;

-- ───────────── Functions: bookings ─────────────
create function quote_booking(p_listing uuid, p_in date, p_out date, p_guests integer)
returns table (nights integer, nightly_price_kobo bigint, subtotal_kobo bigint, cleaning_fee_kobo bigint,
               service_fee_kobo bigint, tax_kobo bigint, total_kobo bigint)
language plpgsql stable security definer set search_path = '' as $$
declare l public.listings; s public.app_settings; n integer; sub bigint; fee bigint; tax bigint;
begin
  select * into s from public.app_settings;
  select * into l from public.listings where listings.id = p_listing and status = 'published';
  if not found or (l.is_sample and not s.allow_sample_listings) then raise exception 'listing_unavailable'; end if;
  if p_in is null or p_out is null or p_out <= p_in or p_in < (now() at time zone 'Africa/Lagos')::date then
    raise exception 'invalid_dates'; end if;
  n := p_out - p_in;
  if n < l.min_nights or n > l.max_nights then raise exception 'invalid_nights'; end if;
  if p_guests is null or p_guests < 1 or p_guests > l.max_guests then raise exception 'too_many_guests'; end if;
  sub := l.nightly_price_kobo * n;
  fee := round((sub + l.cleaning_fee_kobo) * s.service_fee_bps / 10000.0);
  tax := round((sub + l.cleaning_fee_kobo) * public.tax_rate_bps(l.area_slug) / 10000.0);
  return query select n, l.nightly_price_kobo, sub, l.cleaning_fee_kobo, fee, tax, sub + l.cleaning_fee_kobo + fee + tax;
end $$;

create function expire_holds() returns integer
language sql security definer set search_path = '' as $$
  with x as (update public.bookings set status = 'expired'
              where status = 'held' and hold_expires_at <= now() returning 1)
  select count(*)::int from x;
$$;

create function create_booking(p_guest uuid, p_listing uuid, p_in date, p_out date, p_guests integer)
returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare q record; s public.app_settings; h uuid; b public.bookings;
begin
  select * into s from public.app_settings;
  if not s.bookings_enabled then raise exception 'bookings_paused'; end if;
  -- One booking attempt at a time per listing.
  select host_id into h from public.listings where id = p_listing for update;
  if h is null then raise exception 'listing_unavailable'; end if;
  if h = p_guest then raise exception 'own_listing'; end if;
  update public.bookings set status = 'expired'
   where listing_id = p_listing and status = 'held' and hold_expires_at <= now();
  -- Same guest, same dates, still held: return the existing hold instead of failing.
  select * into b from public.bookings where listing_id = p_listing and guest_id = p_guest and status = 'held'
     and check_in = p_in and check_out = p_out and guests = p_guests;
  if found then return b; end if;
  -- Same guest changed their mind: release their earlier overlapping hold.
  update public.bookings set status = 'expired'
   where listing_id = p_listing and guest_id = p_guest and status = 'held' and stay && daterange(p_in, p_out, '[)');
  select * into q from public.quote_booking(p_listing, p_in, p_out, p_guests);
  if not public.is_available(p_listing, p_in, p_out) then raise exception 'dates_unavailable'; end if;
  insert into public.bookings (listing_id, guest_id, host_id, check_in, check_out, guests, hold_expires_at,
      nightly_price_kobo, subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, tax_kobo, total_kobo)
  values (p_listing, p_guest, h, p_in, p_out, p_guests, now() + make_interval(mins => s.hold_minutes),
      q.nightly_price_kobo, q.subtotal_kobo, q.cleaning_fee_kobo, q.service_fee_kobo, q.tax_kobo, q.total_kobo)
  returning * into b;
  return b;
exception when exclusion_violation then raise exception 'dates_unavailable';
end $$;

-- Called only after the amount and status were read back from Paystack's verify endpoint.
-- Returns: confirmed | already_confirmed | needs_refund | amount_mismatch | unknown_reference
create function confirm_payment(p_reference text, p_amount_kobo bigint, p_currency text, p_provider_id text, p_channel text)
returns text
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; b public.bookings;
begin
  select * into pay from public.payments where reference = p_reference for update;
  if not found then return 'unknown_reference'; end if;
  select * into b from public.bookings where id = pay.booking_id for update;
  if pay.status = 'succeeded' then
    return case when exists (select 1 from public.refunds where payment_id = pay.id and reason = 'booking_not_available')
                then 'needs_refund' else 'already_confirmed' end;
  end if;
  if p_currency <> 'NGN' or p_amount_kobo <> pay.amount_kobo or pay.amount_kobo <> b.total_kobo then
    return 'amount_mismatch';   -- leave untouched, alert an operator
  end if;
  update public.payments set status = 'succeeded', provider_transaction_id = p_provider_id,
         channel = p_channel, paid_at = now() where id = pay.id;
  if b.status in ('held', 'expired') then
    begin
      if exists (select 1 from public.listing_blocks k where k.listing_id = b.listing_id and k.blocked && b.stay) then
        raise exclusion_violation; end if;
      -- An expired hold belonging to someone else must not stop a guest who has paid.
      update public.bookings set status = 'expired' where listing_id = b.listing_id and id <> b.id
         and status = 'held' and hold_expires_at <= now();
      update public.bookings set status = 'confirmed', confirmed_at = now() where id = b.id;
      insert into public.payouts (booking_id, host_id, amount_kobo)
      values (b.id, b.host_id, b.subtotal_kobo + b.cleaning_fee_kobo);
      return 'confirmed';
    exception when exclusion_violation then null;
    end;
  end if;
  -- Paid, but the stay can't be given (taken, cancelled, or already paid by another attempt).
  insert into public.refunds (payment_id, amount_kobo, reason)
  values (pay.id, pay.amount_kobo, 'booking_not_available') on conflict do nothing;
  return 'needs_refund';
end $$;

-- Returns the refund amount in kobo. p_actor must be the guest, the host, or an operator.
create function cancel_booking(p_booking uuid, p_actor uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; s public.app_settings; pay public.payments; days integer; amount bigint; by_guest boolean;
begin
  select * into s from public.app_settings;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking_not_found'; end if;
  by_guest := p_actor = b.guest_id;
  if not by_guest and p_actor <> b.host_id
     and not exists (select 1 from public.user_roles where user_id = p_actor and role = 'operator') then
    raise exception 'booking_not_found'; end if;
  if b.status = 'held' then
    update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor where id = b.id;
    return 0;
  end if;
  if b.status <> 'confirmed' then raise exception 'cannot_cancel'; end if;
  days := b.check_in - (now() at time zone 'Africa/Lagos')::date;
  if by_guest and days <= 0 then raise exception 'cannot_cancel'; end if;
  amount := case
    when not by_guest                   then b.total_kobo
    when days >= s.full_refund_days     then b.total_kobo
    when days >= s.partial_refund_days  then round(b.total_kobo * s.partial_refund_bps / 10000.0)
    else 0 end;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor where id = b.id;
  update public.payouts set status = 'withheld', note = 'booking cancelled' where booking_id = b.id and status = 'due';
  if amount > 0 then
    select * into pay from public.payments where booking_id = b.id and status = 'succeeded'
       and not exists (select 1 from public.refunds r where r.payment_id = payments.id) order by paid_at limit 1;
    insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, amount, 'cancelled');
  end if;
  return amount;
end $$;

create function complete_stays() returns integer
language sql security definer set search_path = '' as $$
  with x as (update public.bookings set status = 'completed'
              where status = 'confirmed' and check_out <= (now() at time zone 'Africa/Lagos')::date returning 1)
  select count(*)::int from x;
$$;

create function block_dates(p_listing uuid, p_from date, p_to date, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid; new_id uuid;
begin
  select host_id into h from public.listings where id = p_listing for update;
  if h is null or (h <> auth.uid() and not public.is_operator()) then raise exception 'listing_not_found'; end if;
  if exists (select 1 from public.bookings where listing_id = p_listing and stay && daterange(p_from, p_to, '[)')
              and (status = 'confirmed' or (status = 'held' and hold_expires_at > now()))) then
    raise exception 'dates_booked'; end if;
  insert into public.listing_blocks (listing_id, blocked, note)
  values (p_listing, daterange(p_from, p_to, '[)'), p_note) returning id into new_id;
  return new_id;
end $$;

-- ───────────── Functions: messaging, limits ─────────────
create function start_conversation(p_listing uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); h uuid; cid uuid;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  select host_id into h from public.listings where id = p_listing and status = 'published'
     and (not is_sample or (select allow_sample_listings from public.app_settings));
  if h is null then raise exception 'listing_unavailable'; end if;
  if h = me then raise exception 'own_listing'; end if;
  insert into public.conversations (listing_id, guest_id, host_id) values (p_listing, me, h)
  on conflict (listing_id, guest_id) do update set listing_id = excluded.listing_id returning id into cid;
  return cid;
end $$;

create function mark_read(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversations
     set guest_read_at = case when guest_id = auth.uid() then now() else guest_read_at end,
         host_read_at  = case when host_id  = auth.uid() then now() else host_read_at end
   where id = p_conversation and auth.uid() in (guest_id, host_id);
$$;

create function can_message(p_conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation and auth.uid() in (c.guest_id, c.host_id)
       and not exists (select 1 from public.user_blocks b
                        where (b.blocker_id, b.blocked_id) in ((c.guest_id, c.host_id), (c.host_id, c.guest_id))));
$$;

-- Returns true while the caller is within the limit.
create function hit_rate_limit(p_bucket text, p_window_seconds integer, p_max integer) returns boolean
language sql security definer set search_path = '' as $$
  insert into public.rate_limits (bucket, window_start)
  values (p_bucket, to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds))
  on conflict (bucket, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits <= p_max;
$$;

-- ───────────── Row level security ─────────────
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select on places, tags, calendar_events, listings, listing_photos to anon, authenticated;
grant select on profiles, user_roles, listing_private, listing_blocks, saved_listings, bookings, payments, refunds,
                payouts, conversations, messages, user_blocks, push_tokens to authenticated;
grant update (first_name, last_name, phone, avatar_path) on profiles to authenticated;
grant insert, delete on saved_listings, user_blocks to authenticated;
grant insert, update, delete on push_tokens to authenticated;
grant delete on listing_blocks to authenticated;
grant insert (id, conversation_id, sender_id, body) on messages to authenticated;
grant insert (reporter_id, listing_id, conversation_id, reason) on reports to authenticated;

create policy read_places   on places          for select using (true);
create policy read_tags     on tags            for select using (true);
create policy read_calendar on calendar_events for select using (true);

create function sample_ok(p_is_sample boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select not p_is_sample or (select allow_sample_listings from public.app_settings);
$$;
create policy read_listings on listings for select
  using ((status = 'published' and sample_ok(is_sample)) or host_id = (select auth.uid()) or is_operator());
create policy read_photos on listing_photos for select
  using (exists (select 1 from listings l where l.id = listing_id));

create policy own_profile        on profiles   for select to authenticated using (id = (select auth.uid()) or is_operator());
create policy own_profile_update on profiles   for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy own_roles          on user_roles for select to authenticated using (user_id = (select auth.uid()));

create policy read_private on listing_private for select to authenticated using (
  is_operator()
  or exists (select 1 from listings l where l.id = listing_id and l.host_id = (select auth.uid()))
  or exists (select 1 from bookings b where b.listing_id = listing_private.listing_id
              and b.guest_id = (select auth.uid()) and b.status = 'confirmed'));

create policy host_blocks on listing_blocks for select to authenticated
  using (is_operator() or exists (select 1 from listings l where l.id = listing_id and l.host_id = (select auth.uid())));
create policy host_unblock on listing_blocks for delete to authenticated
  using (is_operator() or exists (select 1 from listings l where l.id = listing_id and l.host_id = (select auth.uid())));

create policy own_saved on saved_listings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy read_bookings on bookings for select to authenticated
  using (guest_id = (select auth.uid()) or (host_id = (select auth.uid()) and status in ('confirmed', 'completed', 'cancelled')) or is_operator());
create policy read_payments on payments for select to authenticated
  using (is_operator() or exists (select 1 from bookings b where b.id = booking_id and b.guest_id = (select auth.uid())));
create policy read_refunds on refunds for select to authenticated
  using (is_operator() or exists (select 1 from payments p join bookings b on b.id = p.booking_id
          where p.id = payment_id and b.guest_id = (select auth.uid())));
create policy read_payouts on payouts for select to authenticated
  using (host_id = (select auth.uid()) or is_operator());

create policy read_conversations on conversations for select to authenticated
  using ((select auth.uid()) in (guest_id, host_id));
create policy read_messages on messages for select to authenticated
  using (exists (select 1 from conversations c where c.id = conversation_id));
create policy send_message on messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and can_message(conversation_id));
create policy own_user_blocks on user_blocks for all to authenticated
  using (blocker_id = (select auth.uid())) with check (blocker_id = (select auth.uid()));
create policy send_report on reports for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy own_push on push_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Names shown in messages and on listings, without exposing phone numbers.
create view public_profiles with (security_barrier) as
  select id, first_name, avatar_path from profiles where deleted_at is null;
revoke all on public_profiles from anon, authenticated;
grant select on public_profiles to anon, authenticated;

-- Postgres lets everyone run new functions by default. Close that, then open only what the app calls.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function is_operator(), sample_ok(boolean), can_message(uuid), is_available(uuid, date, date),
  quote_booking(uuid, date, date, integer), search_listings(jsonb, integer, integer) to anon, authenticated;
grant execute on function start_conversation(uuid), mark_read(uuid),
  block_dates(uuid, date, date, text) to authenticated;
grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;
