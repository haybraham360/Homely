-- The 26 sample stays from `npm run seed`. Run the seed before these tests.
-- docs/11: totals in search equal quote_booking(), and samples vanish when the setting is off.
begin;
select plan(17);

select is((select count(*)::int from listings where is_sample), 26,
  'the 26 sample stays are loaded (run `npm run seed` if this fails)');
select is((select count(*)::int from places where slug not like 'test-%'), 52, 'all 52 places from data/ are loaded');
-- The exact tag lists. src/lib/tags-contract.test.ts checks these lists against the search contract,
-- so the contract, data/tags.json and this table must all agree.
select is((select array_agg(slug order by slug) from tags where kind = 'amenity'),
  array['air_conditioning', 'balcony', 'elevator', 'gated_estate', 'generator', 'ground_floor', 'gym', 'hot_water', 'inverter_solar', 'kitchen', 'parking', 'pool', 'power_24_7', 'private_garden', 'security', 'smart_tv', 'snooker_games', 'washing_machine', 'wifi', 'workspace']::text[],
  'the amenity tags in the database are exactly the contract''s');
select is((select array_agg(slug order by slug) from tags where kind = 'vibe'),
  array['family_friendly', 'group_hangout', 'luxury', 'near_beach', 'near_nightlife', 'quiet', 'romantic', 'sea_view', 'simple_budget', 'work_ready']::text[],
  'the vibe tags in the database are exactly the contract''s');

-- The same stay priced by search and by quote, for every sample, at each stay's minimum nights.
create temp table priced as
select l.id,
       s.total_kobo as search_total,
       q.total_kobo as quote_total
  from listings l
 cross join lateral (select tests.today() + 60 as d_in, tests.today() + 60 + l.min_nights as d_out) d
  left join lateral (select x.total_kobo from search_listings(
                       jsonb_build_object('check_in', d.d_in, 'check_out', d.d_out), 50, 0) x
                      where x.id = l.id) s on true
 cross join lateral quote_booking(l.id, d.d_in, d.d_out, 1) q
 where l.is_sample;
select is((select count(*)::int from priced where search_total is not null), 26,
  'search finds every sample stay for free dates');
select is((select count(*)::int from priced where search_total = quote_total), 26,
  'search total equals quote_booking() for every sample stay, with no tax');

insert into tax_rules (place_slug, name, rate_bps, is_active) values ('lagos-state', 'Test Lagos tax', 500, true);
create temp table taxed as
select l.id, s.total_kobo as search_total, q.total_kobo as quote_total, q.tax_kobo
  from listings l
 cross join lateral (select tests.today() + 60 as d_in, tests.today() + 60 + l.min_nights as d_out) d
  left join lateral (select x.total_kobo from search_listings(
                       jsonb_build_object('check_in', d.d_in, 'check_out', d.d_out), 50, 0) x
                      where x.id = l.id) s on true
 cross join lateral quote_booking(l.id, d.d_in, d.d_out, 1) q
 where l.is_sample;
select ok((select count(*) from taxed where tax_kobo > 0) > 0, 'the Lagos tax applies to the Lagos samples');
select is((select count(*)::int from taxed where search_total = quote_total), 26,
  'search total equals quote_booking() for every sample stay, with an active tax rule');
delete from tax_rules where place_slug = 'lagos-state';

-- Turn samples off, as in production.
create temp table ids as
select (select id from listings where is_sample order by external_ref limit 1) as sample_listing,
       tests.create_user('guest@test.homely', 'Ada') as guest;
grant select on ids to anon, authenticated;
update app_settings set allow_sample_listings = false;

select is((select count(*)::int from search_listings('{}'::jsonb, 50, 0) x
            join listings l on l.id = x.id where l.is_sample), 0,
  'with samples off, search returns no sample stays');
select throws_ok($$ select * from quote_booking((select sample_listing from ids), tests.today() + 60, tests.today() + 63, 1) $$,
  'listing_unavailable', 'with samples off, a sample stay cannot be priced');
select throws_ok($$ select create_booking((select guest from ids), (select sample_listing from ids),
                                         tests.today() + 60, tests.today() + 63, 1) $$,
  'listing_unavailable', 'with samples off, a sample stay cannot be booked');

select tests.as_anon();
select is((select count(*)::int from listings where is_sample), 0, 'with samples off, signed out sees no sample stay page');
select is((select count(*)::int from listing_photos p where p.listing_id = (select sample_listing from ids)), 0,
  'with samples off, signed out sees no sample photos');
select tests.as_user((select guest from ids));
select is((select count(*)::int from listings where is_sample), 0, 'with samples off, a guest sees no sample stay page');
select throws_ok($$ select start_conversation((select sample_listing from ids)) $$,
  'listing_unavailable', 'with samples off, nobody can message about a sample stay');
select tests.as_admin();

update app_settings set allow_sample_listings = true;
select tests.as_anon();
select is((select count(*)::int from listings where is_sample), 26, 'with samples on, signed out sees all 26');
select tests.as_admin();
select is((select allow_sample_listings from app_settings), true, 'samples are on in the local database');

select * from finish();
rollback;
