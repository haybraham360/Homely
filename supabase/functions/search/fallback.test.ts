import { assertEquals } from './assert.ts';
import { DATES_NOTE, fallbackParse, unreadDates } from './fallback.ts';
import { EMPTY_FILTERS } from './resolve.ts';
import { TODAY, refs } from './test-data.ts';

const read = (text: string, current = null) => fallbackParse(text, { refs, today: TODAY, current });

Deno.test('the Phase 3 check: "2 bedroom Lekki under 150k"', () => {
  const p = read('2 bedroom Lekki under 150k');
  assertEquals(
    [p.intent, p.places, p.bedrooms_min, p.budget_max_naira, p.budget_basis],
    ['search', ['lekki'], 2, 150000, 'per_night'],
  );
});

Deno.test('places: names, aliases and the most specific match', () => {
  assertEquals(read('somewhere in lekki phase 1').places, ['lekki-phase-1']);
  assertEquals(read('Quiet place in VI.').places, ['victoria-island']);
  assertEquals(read('yaba or surulere').places, ['yaba', 'surulere']);
  assertEquals(read('shortlet in lag').places, ['lagos']);
});

Deno.test('landmarks become "near"', () => {
  const p = read('close to lagos airport');
  assertEquals([p.places, p.near], [[], 'murtala-muhammed-airport']);
});

Deno.test('rooms, guests and nights, in digits or words', () => {
  const p = read('3 bedrooms for 6 guests, two nights');
  assertEquals([p.bedrooms_min, p.guests, p.nights], [3, 6, 2]);
  assertEquals(read('I wan stay for Lekki, 2 room').bedrooms_min, 2);
  assertEquals(read('9 of us').guests, 9);
  assertEquals(read('four people').guests, 4);
});

Deno.test('budgets: under, max, no pass, k and m', () => {
  assertEquals(read('make e no pass 100k').budget_max_naira, 100000);
  assertEquals(read('max ₦120,000').budget_max_naira, 120000);
  assertEquals(read('not more than 1.5m').budget_max_naira, 1500000);
  const total = read('5 nights, under 400k total');
  assertEquals([total.budget_max_naira, total.budget_basis], [400000, 'whole_stay']);
  // A plain number is not a budget.
  assertEquals(read('2 bedroom lekki').budget_max_naira, null);
});

Deno.test('tonight and tomorrow', () => {
  const tonight = read('Abuja tonight');
  assertEquals([tonight.check_in, tonight.check_out], ['2026-12-22', '2026-12-23']);
  const tomorrow = read('tomorrow for 3 nights');
  assertEquals([tomorrow.check_in, tomorrow.check_out, tomorrow.nights], ['2026-12-23', null, 3]);
});

Deno.test('tag words and their synonyms', () => {
  const p = read('quiet place wey get constant light, wifi and pool, cheap');
  assertEquals(p.amenities, ['power_24_7', 'wifi', 'pool']);
  assertEquals(p.vibes, ['quiet', 'simple_budget']);
  assertEquals(read('self con with AC').property_types, ['studio']);
  assertEquals(read('self con with AC').amenities, ['air_conditioning']);
});

Deno.test('never invents a place, date or budget', () => {
  const p = read('somewhere nice please');
  assertEquals(
    [p.places, p.near, p.check_in, p.check_out, p.budget_max_naira, p.guests],
    [[], null, null, null, null, null],
  );
});

Deno.test('a follow-up keeps the current search and adds to it', () => {
  const current = { ...EMPTY_FILTERS, place_slugs: ['lekki-phase-1'], bedrooms_min: 2, amenities: ['wifi'] } as typeof EMPTY_FILTERS;
  const p = fallbackParse('add a pool', { refs, today: TODAY, current });
  assertEquals([p.places, p.bedrooms_min, p.amenities], [['lekki-phase-1'], 2, ['wifi', 'pool']]);
  const moved = fallbackParse('ikate instead', { refs, today: TODAY, current });
  assertEquals(moved.places, ['ikate']);
});

Deno.test('on every eval case, never sets a budget, date or place the guest did not give', () => {
  const lines = Deno.readTextFileSync(new URL('../../../evals/search-cases.jsonl', import.meta.url))
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  for (const c of lines) {
    if (c.current) continue;
    const p = fallbackParse(c.text, { refs, today: c.today, current: null });
    const e = c.expect as Record<string, unknown>;
    const has = (...keys: string[]) => keys.some((k) => k in e && e[k] !== null && !(Array.isArray(e[k]) && (e[k] as unknown[]).length === 0));
    if (!has('budget_max_naira', 'budget_min_naira')) {
      assertEquals([p.budget_min_naira, p.budget_max_naira], [null, null], `${c.id} budget`);
    }
    if (!has('check_in', 'check_out', 'window_from', 'window_to')) {
      assertEquals([p.check_in, p.check_out], [null, null], `${c.id} dates`);
    }
    if (!has('places', 'near')) {
      assertEquals([p.places, p.near], [[], null], `${c.id} place`);
    }
  }
});

Deno.test('review: counts after "max" or "less than" are not budgets', () => {
  for (const text of ['max 4 guests in yaba', 'at most 3 nights in ikeja', 'less than 2 bedroom lekki', 'we be 4, max 4 guests for yaba']) {
    assertEquals(read(text).budget_max_naira, null, text);
  }
  assertEquals(read('under 50').budget_max_naira, null);
  assertEquals(read('under 50000').budget_max_naira, 50000);
  assertEquals(read('under ₦9,500').budget_max_naira, 9500);
});

Deno.test('review: "not", "no" and "without" are respected', () => {
  const p = read('somewhere in Lagos but not on the island');
  assertEquals([p.places, p.excluded_places], [['lagos'], ['lagos-island']]);
  const q = read('abeg no gen, i need quiet place for ikoyi');
  assertEquals([q.amenities, q.vibes, q.places], [[], ['quiet'], ['ikoyi']]);
  assertEquals(read('quiet place for ikoyi, no generator noise abeg').amenities, []);
});

Deno.test('review: "next tomorrow" and "day after tomorrow" are two days away', () => {
  assertEquals(read('next tomorrow for VI, 2 nights').check_in, '2026-12-24');
  assertEquals(read('day after tomorrow').check_in, '2026-12-24');
});

Deno.test('review: adults and children add up; infants are not counted', () => {
  assertEquals(read('2 adults 3 kids + 1 infant, ikoyi').guests, 5);
  assertEquals(read('two adults and one child').guests, 3);
});

Deno.test('review: "budget" and "outside" alone do not add a vibe', () => {
  assertEquals(read('budget 600k abuja').vibes, []);
  assertEquals(read('outside lagos').vibes, []);
});

Deno.test('re-review: everyday "no" and "not" do not leave the place out', () => {
  for (const [text, place] of [
    ['no wahala, lekki 2 bedroom this weekend', 'lekki'],
    ['abeg no vex, ikoyi tonight', 'ikoyi'],
    ['I no mind yaba', 'yaba'],
    ['not too expensive lekki', 'lekki'],
  ] as const) {
    const p = read(text);
    assertEquals([p.places, p.excluded_places], [[place], []], text);
  }
  assertEquals(read('lekki, no party, pool').amenities, ['pool']);
  assertEquals(read('ikoyi but no be lekki').excluded_places, ['lekki']);
  assertEquals(read('lagos without the island').excluded_places, ['lagos-island']);
});

Deno.test('re-review: "within 500m of the beach" is a distance, not a budget', () => {
  assertEquals(read('within 500m of the beach in lekki').budget_max_naira, null);
  assertEquals(read('within 5m walk of the mall').budget_max_naira, null);
  assertEquals(read('within 100k for lekki').budget_max_naira, 100000);
});

Deno.test('review: pets, parties and smoking are never dropped, and "no" is respected', () => {
  const rules = (text: string) => { const p = read(text); return [p.pets, p.events, p.smoking]; };
  assertEquals(rules('lekki, dog friendly, party for 20 people'), [true, true, false]);
  assertEquals(rules('Ikeja GRA, I have a dog'), [true, false, false]);
  assertEquals(rules('where I can smoke'), [false, false, true]);
  for (const text of ['no party, no pets', 'non smoking flat in yaba', 'party of 6, ikoyi', 'quiet flat']) {
    assertEquals(rules(text), [false, false, false], text);
  }
});

Deno.test('review: dates it cannot read are said, not lost', () => {
  for (const text of ['3 days from 31st dec, VI', 'ikate 26-29 dec', 'yaba nxt wk', 'lekki next friday', 'abuja 3/1', 'christmas in lagos', 'may 4 in yaba']) {
    assertEquals(unreadDates(text), DATES_NOTE, text);
  }
  for (const text of ['light 24/7 in yaba', 'tonight in lekki', 'may I bring my dog', '2 bedroom lekki', 'march road']) {
    assertEquals(unreadDates(text), null, text);
  }
  assertEquals(read('3 days in VI').nights, 3);
});
