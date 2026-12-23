import { assertEquals } from './assert.ts';
import { loosenSteps } from './loosen.ts';
import { EMPTY_FILTERS } from './resolve.ts';
import { refs } from './test-data.ts';

const strict = {
  ...EMPTY_FILTERS,
  place_slugs: ['lekki-phase-1'],
  check_in: '2026-12-25',
  check_out: '2026-12-27',
  guests: 4,
  bedrooms_min: 2,
  nightly_max_kobo: 15_000_000,
  amenities: ['pool', 'gym', 'power_24_7', 'ground_floor', 'security'] as typeof EMPTY_FILTERS.amenities,
  pets: true,
  events: true,
};

Deno.test('loosens one thing at a time, in the order from docs/03', () => {
  const steps = loosenSteps(strict, refs);
  assertEquals(
    steps.map((s) => s.change),
    [
      'Left out a swimming pool and a gym',
      'Raised the price limit to ₦180,000',
      'Searched all of Lekki',
      'Included stays with 1 bedroom',
    ],
  );
  // Each step keeps the ones before it.
  const last = steps.at(-1)!.filters;
  assertEquals(last.amenities, ['power_24_7', 'ground_floor', 'security']);
  assertEquals(last.nightly_max_kobo, 18_000_000);
  assertEquals(last.place_slugs, ['lekki']);
  assertEquals(last.bedrooms_min, 1);
});

Deno.test('never loosens guests, dates, pets, events or the kept amenities', () => {
  for (const { filters } of loosenSteps(strict, refs)) {
    assertEquals(
      [filters.guests, filters.check_in, filters.check_out, filters.pets, filters.events],
      [4, '2026-12-25', '2026-12-27', true, true],
    );
    for (const kept of ['power_24_7', 'ground_floor', 'security'] as const) {
      assertEquals(filters.amenities.includes(kept), true);
    }
  }
});

Deno.test('skips steps that would change nothing', () => {
  const steps = loosenSteps({ ...EMPTY_FILTERS, amenities: ['power_24_7'], guests: 2 }, refs);
  assertEquals(steps, []);
});

Deno.test('price: whole-stay limits rise too, and stay whole naira', () => {
  const steps = loosenSteps({ ...EMPTY_FILTERS, total_max_kobo: 33_333_300, nights: 3 }, refs);
  assertEquals(steps.map((s) => s.change), ['Raised the total price limit to ₦400,000']);
  assertEquals(steps[0]!.filters.total_max_kobo, 40_000_000);
});

Deno.test('area: each place widens to its parent; bedrooms 1 becomes any', () => {
  const steps = loosenSteps({ ...EMPTY_FILTERS, place_slugs: ['ikoyi', 'yaba'], bedrooms_min: 1 }, refs);
  assertEquals(steps.map((s) => s.change), [
    'Searched all of Lagos Island side and Lagos Mainland',
    'Included stays with any number of bedrooms',
  ]);
  assertEquals(steps[1]!.filters.bedrooms_min, null);
});

Deno.test('review: a raised whole-stay limit says it is the total', () => {
  const steps = loosenSteps({ ...EMPTY_FILTERS, total_max_kobo: 40_000_000, nights: 3 }, refs);
  assertEquals(steps.map((s) => s.change), ['Raised the total price limit to ₦480,000']);
});

Deno.test('re-review: with both price limits, the change names both', () => {
  const steps = loosenSteps({ ...EMPTY_FILTERS, nightly_max_kobo: 15_000_000, total_max_kobo: 40_000_000, nights: 3 }, refs);
  assertEquals(steps.map((s) => s.change), ['Raised the price limit to ₦180,000 a night and ₦480,000 in total']);
});
