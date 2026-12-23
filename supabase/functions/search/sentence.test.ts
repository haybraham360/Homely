import { assertEquals } from './assert.ts';
import { EMPTY_FILTERS } from './resolve.ts';
import { buildSentence, sentenceText } from './sentence.ts';
import { TODAY, refs } from './test-data.ts';

const f = (over: Partial<typeof EMPTY_FILTERS>) => ({ ...EMPTY_FILTERS, ...over });

Deno.test('the example from docs/03 reads the same', () => {
  const parts = buildSentence(
    f({
      vibes: ['quiet'],
      bedrooms_min: 2,
      place_slugs: ['lekki-phase-1'],
      check_in: '2026-12-25',
      check_out: '2026-12-27',
      guests: 4,
      nightly_max_kobo: 15_000_000,
      amenities: ['pool'],
    }),
    refs,
    TODAY,
  );
  assertEquals(parts, [
    { text: 'Quiet', field: 'vibes' },
    { text: ' ', field: null },
    { text: '2-bedroom', field: 'rooms' },
    { text: ' in ', field: null },
    { text: 'Lekki Phase 1', field: 'place' },
    { text: ', ', field: null },
    { text: '25–27 Dec', field: 'dates' },
    { text: ', for ', field: null },
    { text: '4 guests', field: 'guests' },
    { text: ', ', field: null },
    { text: 'under ₦150,000 a night', field: 'price' },
    { text: ', with ', field: null },
    { text: 'a swimming pool', field: 'amenities' },
  ]);
});

Deno.test('no filters at all', () => {
  assertEquals(sentenceText(buildSentence(EMPTY_FILTERS, refs, TODAY)), 'Stays anywhere in Nigeria');
  assertEquals(buildSentence(EMPTY_FILTERS, refs, TODAY)[2], { text: 'anywhere in Nigeria', field: 'place' });
});

Deno.test('type, near, excluded places and the map area', () => {
  const t = (over: Partial<typeof EMPTY_FILTERS>) => sentenceText(buildSentence(f(over), refs, TODAY));
  assertEquals(t({ property_types: ['studio'], near_slug: 'ui-ibadan' }), 'Studio near University of Ibadan');
  assertEquals(
    t({ place_slugs: ['lagos'], excluded_place_slugs: ['lagos-island'] }),
    'Stays in Lagos, not in Lagos Island side',
  );
  assertEquals(t({ bounds: { north: 1, south: 0, east: 1, west: 0 } }), 'Stays in this map area');
  assertEquals(
    t({ bedrooms_min: 2, bathrooms_min: 2, property_types: ['apartment', 'house'], place_slugs: ['yaba', 'surulere'] }),
    '2-bedroom, 2-bathroom apartment or house in Yaba or Surulere',
  );
  assertEquals(t({ vibes: ['romantic', 'near_beach'] }), 'Romantic, beachside stays anywhere in Nigeria');
});

Deno.test('dates: exact, flexible and nights only', () => {
  const t = (over: Partial<typeof EMPTY_FILTERS>) => sentenceText(buildSentence(f(over), refs, TODAY));
  assertEquals(t({ check_in: '2026-12-31', check_out: '2027-01-03' }), 'Stays anywhere in Nigeria, 31 Dec 2026 – 3 Jan 2027');
  assertEquals(
    t({ window_from: '2027-01-01', window_to: '2027-01-31', nights: 2 }),
    'Stays anywhere in Nigeria, 2 nights within 1–31 Jan 2027',
  );
  assertEquals(t({ nights: 1 }), 'Stays anywhere in Nigeria, 1 night');
});

Deno.test('guests, prices and rules', () => {
  const t = (over: Partial<typeof EMPTY_FILTERS>) => sentenceText(buildSentence(f(over), refs, TODAY));
  assertEquals(t({ guests: 1 }), 'Stays anywhere in Nigeria, for 1 guest');
  assertEquals(
    t({ nightly_min_kobo: 8_000_000, nightly_max_kobo: 12_000_000 }),
    'Stays anywhere in Nigeria, ₦80,000–₦120,000 a night',
  );
  assertEquals(t({ nightly_min_kobo: 8_000_000 }), 'Stays anywhere in Nigeria, from ₦80,000 a night');
  assertEquals(t({ total_max_kobo: 40_000_000, nights: 5 }), 'Stays anywhere in Nigeria, 5 nights, under ₦400,000 in total');
  assertEquals(t({ pets: true, events: true }), 'Stays anywhere in Nigeria, pets and events allowed');
});

Deno.test('at most three amenities, then "and N more"', () => {
  const parts = buildSentence(
    f({ amenities: ['power_24_7', 'wifi', 'pool', 'gym', 'parking'] }),
    refs,
    TODAY,
  );
  assertEquals(parts.at(-1), { text: '24-hour power, Wi-Fi, a swimming pool and 2 more', field: 'amenities' });
});
