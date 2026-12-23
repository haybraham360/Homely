import { assertEquals, assert } from './assert.ts';
import { EMPTY_FILTERS, checkFilters, resolveParsed } from './resolve.ts';
import { TODAY, parsed, refs } from './test-data.ts';

const ctx = { refs, today: TODAY, current: null };

Deno.test('places: slugs, names and aliases become slugs', () => {
  const r = resolveParsed(parsed({ places: ['lekki-phase-1', 'Victoria Island', 'yaba'] }), ctx);
  assertEquals(r.outcome, 'results');
  assertEquals(r.filters.place_slugs, ['lekki-phase-1', 'victoria-island', 'yaba']);
  assertEquals(r.notes, []);
});

Deno.test('places: a place we do not cover is named, never swapped', () => {
  const r = resolveParsed(parsed({ places: ['Owerri'], bedrooms_min: 2 }), ctx);
  assertEquals(r.outcome, 'place_not_covered');
  assertEquals(r.filters.place_slugs, []);
  assertEquals(r.notes, ["We don't have stays in Owerri yet. Try one of these cities."]);
});

Deno.test('places: an unknown place beside a known one is left out with a note', () => {
  const r = resolveParsed(parsed({ places: ['yaba', 'Owerri'] }), ctx);
  assertEquals(r.outcome, 'results');
  assertEquals(r.filters.place_slugs, ['yaba']);
  assertEquals(r.notes, ["We don't have stays in Owerri yet, so we left it out."]);
});

Deno.test('places: a landmark named as a place becomes "near"', () => {
  const r = resolveParsed(parsed({ places: ['murtala-muhammed-airport'] }), ctx);
  assertEquals(r.filters.place_slugs, []);
  assertEquals(r.filters.near_slug, 'murtala-muhammed-airport');
});

Deno.test('places: excluded places and near are checked too', () => {
  const r = resolveParsed(
    parsed({ places: ['lagos'], excluded_places: ['lagos-island', 'atlantis'], near: 'atlantis' }),
    ctx,
  );
  assertEquals(r.filters.excluded_place_slugs, ['lagos-island']);
  assertEquals(r.filters.near_slug, null);
  assertEquals(r.notes, [
    "We couldn't find atlantis on our map, so we couldn't leave it out.",
    "We couldn't find atlantis on our map, so we searched without it.",
  ]);
});

Deno.test('dates: a good range passes', () => {
  const r = resolveParsed(parsed({ check_in: '2026-12-25', check_out: '2026-12-27' }), ctx);
  assertEquals([r.filters.check_in, r.filters.check_out, r.filters.nights], ['2026-12-25', '2026-12-27', null]);
  assertEquals(r.notes, []);
});

Deno.test('dates: check-in only uses the nights given', () => {
  const r = resolveParsed(parsed({ check_in: '2026-12-23', nights: 3 }), ctx);
  assertEquals([r.filters.check_in, r.filters.check_out], ['2026-12-23', '2026-12-26']);
  assertEquals(r.notes, []);
});

Deno.test('dates: check-in only, no nights, means 2 nights with a note', () => {
  const r = resolveParsed(parsed({ check_in: '2026-12-23' }), ctx);
  assertEquals([r.filters.check_in, r.filters.check_out], ['2026-12-23', '2026-12-25']);
  assertEquals(r.notes, ['We searched for 2 nights. Change the dates if you need a different stay.']);
});

Deno.test('dates: past, backwards, too long and unreal dates are dropped with a note', () => {
  for (const [check_in, check_out] of [
    ['2026-12-20', '2026-12-23'],
    ['2026-12-28', '2026-12-26'],
    ['2026-12-23', '2027-04-01'],
    ['2026-02-30', '2026-03-02'],
  ]) {
    const r = resolveParsed(parsed({ check_in, check_out }), ctx);
    assertEquals([r.filters.check_in, r.filters.check_out], [null, null], `${check_in} to ${check_out}`);
    assertEquals(r.notes.length, 1, `${check_in} to ${check_out}`);
  }
});

Deno.test('dates: check-out with no check-in is dropped', () => {
  const r = resolveParsed(parsed({ check_out: '2026-12-27' }), ctx);
  assertEquals(r.filters.check_out, null);
  assertEquals(r.notes.length, 1);
});

Deno.test('dates: flexible window keeps nights and starts no earlier than today', () => {
  const r = resolveParsed(parsed({ window_from: '2026-12-01', window_to: '2027-01-31', nights: 2 }), ctx);
  assertEquals([r.filters.window_from, r.filters.window_to, r.filters.nights], [TODAY, '2027-01-31', 2]);
});

Deno.test('dates: a window with no nights means 2 nights', () => {
  const r = resolveParsed(parsed({ window_from: '2027-01-01', window_to: '2027-01-31' }), ctx);
  assertEquals(r.filters.nights, 2);
});

Deno.test('dates: a window shorter than the stay is dropped', () => {
  const r = resolveParsed(parsed({ window_from: '2027-01-01', window_to: '2027-01-03', nights: 5 }), ctx);
  assertEquals([r.filters.window_from, r.filters.window_to], [null, null]);
  assertEquals(r.notes.length, 1);
});

Deno.test('dates: exact dates win over a window', () => {
  const r = resolveParsed(
    parsed({ check_in: '2027-01-08', check_out: '2027-01-10', window_from: '2027-01-01', window_to: '2027-01-31' }),
    ctx,
  );
  assertEquals([r.filters.window_from, r.filters.window_to], [null, null]);
});

Deno.test('dates: moon-sighted holidays get a note', () => {
  const r = resolveParsed(parsed({ check_in: '2027-05-16', check_out: '2027-05-19' }), ctx);
  assertEquals(r.notes.length, 1);
  assert(r.notes[0]!.includes('moon'), r.notes[0]);
});

Deno.test('money: a nightly budget becomes kobo', () => {
  const r = resolveParsed(parsed({ budget_min_naira: 80000, budget_max_naira: 120000, budget_basis: 'per_night' }), ctx);
  assertEquals([r.filters.nightly_min_kobo, r.filters.nightly_max_kobo, r.filters.total_max_kobo], [8_000_000, 12_000_000, null]);
});

Deno.test('money: no basis means per night', () => {
  const r = resolveParsed(parsed({ budget_max_naira: 150000 }), ctx);
  assertEquals(r.filters.nightly_max_kobo, 15_000_000);
});

Deno.test('money: a whole-stay budget with known nights is a total limit', () => {
  const r = resolveParsed(parsed({ nights: 5, budget_max_naira: 400000, budget_basis: 'whole_stay' }), ctx);
  assertEquals([r.filters.total_max_kobo, r.filters.nightly_max_kobo], [40_000_000, null]);
  const d = resolveParsed(
    parsed({ check_in: '2026-12-31', check_out: '2027-01-03', budget_max_naira: 1200000, budget_basis: 'whole_stay' }),
    ctx,
  );
  assertEquals(d.filters.total_max_kobo, 120_000_000);
});

Deno.test('money: a whole-stay budget without nights asks for them', () => {
  const r = resolveParsed(parsed({ budget_max_naira: 400000, budget_basis: 'whole_stay' }), ctx);
  assertEquals([r.filters.total_max_kobo, r.filters.nightly_max_kobo], [null, null]);
  assertEquals(r.notes, ['Tell us how many nights so we can check your total budget.']);
});

Deno.test('money: a minimum above the maximum is dropped; silly amounts are ignored', () => {
  const r = resolveParsed(parsed({ budget_min_naira: 200000, budget_max_naira: 100000 }), ctx);
  assertEquals([r.filters.nightly_min_kobo, r.filters.nightly_max_kobo], [null, 10_000_000]);
  assertEquals(r.notes.length, 1);
  const s = resolveParsed(parsed({ budget_max_naira: -5 }), ctx);
  assertEquals(s.filters.nightly_max_kobo, null);
});

Deno.test('numbers are clamped to the contract limits', () => {
  const r = resolveParsed(parsed({ guests: 50, bedrooms_min: 40, beds_min: 0, bathrooms_min: 99, nights: 200 }), ctx);
  assertEquals(
    [r.filters.guests, r.filters.bedrooms_min, r.filters.beds_min, r.filters.bathrooms_min, r.filters.nights],
    [30, 15, null, 20, 90],
  );
  assertEquals(resolveParsed(parsed({ guests: 0 }), ctx).filters.guests, null);
});

Deno.test('lists are cleaned and rules carried', () => {
  const r = resolveParsed(
    parsed({
      property_types: ['villa', 'villa'],
      amenities: ['pool', 'pool', 'gym'],
      vibes: ['quiet'],
      pets: true,
      sort: 'price_low',
      keywords: '  big  compound ',
    }),
    ctx,
  );
  assertEquals(r.filters.property_types, ['villa']);
  assertEquals(r.filters.amenities, ['pool', 'gym']);
  assertEquals(r.filters.vibes, ['quiet']);
  assertEquals([r.filters.pets, r.filters.sort, r.filters.keywords], [true, 'price_low', 'big compound']);
});

Deno.test('cannot_filter becomes one note', () => {
  const r = resolveParsed(parsed({ places: ['lekki'], cannot_filter: ['close to good schools', 'halal kitchen'] }), ctx);
  assertEquals(r.notes, ["We can't check for: close to good schools, halal kitchen. Ask the host before you book."]);
});

Deno.test('not a search keeps the current filters and searches nothing', () => {
  const current = { ...EMPTY_FILTERS, place_slugs: ['yaba'] };
  const r = resolveParsed(parsed({ intent: 'not_a_search' }), { ...ctx, current });
  assertEquals(r.outcome, 'not_a_search');
  assertEquals(r.filters, current);
});

Deno.test('the map area stays only while no place is named', () => {
  const bounds = { north: 6.5, south: 6.4, east: 3.5, west: 3.4 };
  const current = { ...EMPTY_FILTERS, bounds };
  assertEquals(resolveParsed(parsed({ guests: 2 }), { ...ctx, current }).filters.bounds, bounds);
  assertEquals(resolveParsed(parsed({ places: ['yaba'] }), { ...ctx, current }).filters.bounds, null);
});

Deno.test('checkFilters: old dates and unknown places from the phone are dropped', () => {
  const r = checkFilters(
    { ...EMPTY_FILTERS, place_slugs: ['yaba', 'nowhere'], check_in: '2026-12-01', check_out: '2026-12-03' },
    { refs, today: TODAY },
  );
  assertEquals(r.filters.place_slugs, ['yaba']);
  assertEquals([r.filters.check_in, r.filters.check_out], [null, null]);
  assertEquals(r.notes.length, 1);
});

Deno.test('the result always passes the contract', async () => {
  const { ResolvedFilters } = await import('../_shared/search-contract.ts');
  const r = resolveParsed(parsed({ places: ['ikoyi'], guests: 3, budget_max_naira: 500000, amenities: ['pool'] }), ctx);
  assert(ResolvedFilters.safeParse(r.filters).success);
});

Deno.test('checkFilters: repeated amenities and vibes are removed', () => {
  const r = checkFilters(
    { ...EMPTY_FILTERS, amenities: ['wifi', 'wifi', 'pool'], vibes: ['quiet', 'quiet'], property_types: ['villa', 'villa'] },
    { refs, today: TODAY },
  );
  assertEquals([r.filters.amenities, r.filters.vibes, r.filters.property_types], [['wifi', 'pool'], ['quiet'], ['villa']]);
});

Deno.test('review: numbers lowered to the limit say so', () => {
  const r = resolveParsed(parsed({ guests: 50, events: true }), ctx);
  assertEquals(r.filters.guests, 30);
  assertEquals(r.notes, ['We can search for up to 30 guests, so we searched for 30. Ask the host if everyone can stay.']);
  const n = resolveParsed(parsed({ nights: 120 }), ctx);
  assertEquals(n.notes, ['Stays can be up to 90 nights, so we searched for 90.']);
  const b = resolveParsed(parsed({ bedrooms_min: 20 }), ctx);
  assertEquals(b.notes, ['We can search for up to 15 bedrooms, so we searched for 15.']);
});

Deno.test('review: an unknown landmark with no place is not covered, and is named', () => {
  const r = resolveParsed(parsed({ near: 'Unilag Akoka', property_types: ['studio'] }), ctx);
  assertEquals(r.outcome, 'place_not_covered');
  assertEquals(r.notes, ["We couldn't find Unilag Akoka on our map. Try an area or city."]);
});

Deno.test('re-review: a place we do not cover keeps the other notes after its own', () => {
  const r = resolveParsed(parsed({ places: ['Owerri'], check_in: '2026-12-25', guests: 40 }), ctx);
  assertEquals(r.outcome, 'place_not_covered');
  assertEquals(r.notes, [
    "We don't have stays in Owerri yet. Try one of these cities.",
    'We searched for 2 nights. Change the dates if you need a different stay.',
    'We can search for up to 30 guests, so we searched for 30. Ask the host if everyone can stay.',
  ]);
});

Deno.test('review: a place we do not cover keeps the rest of the search', () => {
  const r = resolveParsed(parsed({ places: ['Owerri'], bedrooms_min: 2, check_in: '2026-12-25', check_out: '2026-12-27' }), ctx);
  assertEquals(r.outcome, 'place_not_covered');
  assertEquals([r.filters.place_slugs, r.filters.bedrooms_min, r.filters.check_in], [[], 2, '2026-12-25']);
});

Deno.test('review: an unknown place to leave out is mentioned', () => {
  const r = resolveParsed(parsed({ places: ['lagos'], excluded_places: ['ajegunle'] }), ctx);
  assertEquals(r.notes, ["We couldn't find ajegunle on our map, so we couldn't leave it out."]);
});

Deno.test('review: checkFilters drops a total limit with no nights, and a minimum above the maximum', () => {
  const r = checkFilters({ ...EMPTY_FILTERS, place_slugs: ['lekki'], total_max_kobo: 40_000_000 }, { refs, today: TODAY });
  assertEquals(r.filters.total_max_kobo, null);
  assertEquals(r.notes, ['Tell us how many nights so we can check your total budget.']);
  const past = checkFilters(
    { ...EMPTY_FILTERS, check_in: '2026-12-01', check_out: '2026-12-03', total_max_kobo: 40_000_000 },
    { refs, today: TODAY },
  );
  assertEquals(past.filters.total_max_kobo, null);
  const m = checkFilters({ ...EMPTY_FILTERS, nightly_min_kobo: 9_000_000, nightly_max_kobo: 5_000_000 }, { refs, today: TODAY });
  assertEquals([m.filters.nightly_min_kobo, m.filters.nightly_max_kobo], [null, 5_000_000]);
  const k = checkFilters({ ...EMPTY_FILTERS, keywords: 'big <b>compound</b>' }, { refs, today: TODAY });
  assertEquals(k.filters.keywords, 'big bcompound/b');
});
