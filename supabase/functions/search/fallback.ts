// The simple parser, used when Claude is unavailable, slow, over the daily limit or gives
// an answer we can't use (docs/03-search.md, "When Claude is unavailable").
// It only reads what is plainly written: places and their other names, "N bedroom",
// "under/max/no pass N", "N guests", "N nights", "tonight", "tomorrow" and tag words.
// It never guesses, so the worst case is a broader search.
import type { ParsedSearch, ResolvedFilters } from '../_shared/search-contract.ts';
import { addDays } from '../_shared/dates.ts';
import { filtersToParsed } from './convert.ts';
import { normalize, type Refs } from './refs.ts';

interface Ctx {
  refs: Refs;
  today: string;
  current: ResolvedFilters | null;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12,
};
const N = `(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})`;

/**
 * Other names that are also everyday words ("what is the capital of France").
 * Claude can tell them apart in context; the simple parser can't, so it skips them.
 */
const AMBIGUOUS_PLACE_WORDS = new Set(['the capital', 'landmark']);

const TYPE_PHRASES: [string, ParsedSearch['property_types'][number]][] = [
  ['self contained', 'studio'],
  ['self con', 'studio'],
  ['selfcon', 'studio'],
  ['studio', 'studio'],
  ['guest house', 'guesthouse'],
  ['guesthouse', 'guesthouse'],
  ['hotel room', 'hotel_room'],
  ['hotel', 'hotel_room'],
  ['apartment', 'apartment'],
  ['flat', 'apartment'],
  ['penthouse', 'penthouse'],
  ['duplex', 'duplex'],
  ['villa', 'villa'],
  ['house', 'house'],
];

/** Lower case, commas out of numbers, dots kept only inside numbers (1.5m). */
function clean(text: string): string {
  const joined = text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1');
  return ` ${normalize(joined).replace(/\.(?!\d)|(?<!\d)\./g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function toNumber(word: string): number {
  return NUMBER_WORDS[word] ?? Number(word);
}

function amount(digits: string, unit: string | undefined): number {
  const n = Number(digits);
  if (unit === 'k') return Math.round(n * 1_000);
  if (unit === 'm' || unit === 'million') return Math.round(n * 1_000_000);
  return Math.round(n);
}

interface Hit<T> {
  at: number;
  value: T;
}

/**
 * Finds whole-word phrases, longest first, so "lekki phase 1" wins over "lekki".
 * Each matched stretch of text is used once. Results come back in the order written.
 */
function findPhrases<T>(text: string, phrases: [string, T][]): Hit<T>[] {
  let rest = text;
  const hits: Hit<T>[] = [];
  const sorted = [...phrases]
    .map(([p, v]) => [clean(p).trim(), v] as [string, T])
    .filter(([p]) => p.length > 0)
    .sort((a, b) => b[0].length - a[0].length);
  for (const [phrase, value] of sorted) {
    let from = 0;
    for (;;) {
      const at = rest.indexOf(` ${phrase} `, from);
      if (at < 0) break;
      hits.push({ at, value });
      rest = rest.slice(0, at + 1) + '#'.repeat(phrase.length) + rest.slice(at + 1 + phrase.length);
      from = at + phrase.length;
    }
  }
  return hits.sort((a, b) => a.at - b.at);
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function fallbackParse(text: string, ctx: Ctx): ParsedSearch {
  const { refs, today } = ctx;
  const t = clean(text);
  const startAgain = /\bstart (?:again|over)\b/.test(t);
  const base: ParsedSearch =
    ctx.current && !startAgain
      ? filtersToParsed(ctx.current)
      : filtersToParsed({
          place_slugs: [], excluded_place_slugs: [], near_slug: null, check_in: null, check_out: null,
          window_from: null, window_to: null, nights: null, guests: null, bedrooms_min: null,
          beds_min: null, bathrooms_min: null, property_types: [], amenities: [], vibes: [],
          nightly_min_kobo: null, nightly_max_kobo: null, total_max_kobo: null, bounds: null,
          pets: false, events: false, smoking: false, sort: 'relevance', keywords: null,
        });
  const out: ParsedSearch = { ...base, intent: 'search', cannot_filter: [] };

  // Places and landmarks
  const placePhrases: [string, string][] = [];
  for (const [words, place] of refs.placeByWords) {
    if (!AMBIGUOUS_PLACE_WORDS.has(words)) placePhrases.push([words, place.slug]);
  }
  const places = findPhrases(t, placePhrases).map((h) => refs.placeBySlug.get(h.value)!);
  const areas = unique(places.filter((p) => p.kind !== 'landmark').map((p) => p.slug));
  const landmark = places.find((p) => p.kind === 'landmark');
  if (areas.length) out.places = areas;
  if (landmark) {
    out.near = landmark.slug;
    if (!areas.length) out.places = [];
  }

  // Rooms, guests, nights
  const bedrooms = t.match(new RegExp(` ${N} ?(?:bedrooms?|beds?|bdrms?|br|rooms?) `));
  if (bedrooms) out.bedrooms_min = toNumber(bedrooms[1]!);
  const guests = t.match(new RegExp(` ${N} (?:guests?|people|persons?|adults?|pax|of us) `));
  if (guests) out.guests = toNumber(guests[1]!);
  const nights = t.match(new RegExp(` ${N} nights? `));
  if (nights) out.nights = toNumber(nights[1]!);

  // Dates
  if (/ tonight /.test(t)) {
    out.check_in = today;
    out.check_out = addDays(today, 1);
    out.window_from = null;
    out.window_to = null;
  } else if (/ (?:tomorrow|tmrw|tmr) /.test(t)) {
    out.check_in = addDays(today, 1);
    out.check_out = null;
    out.window_from = null;
    out.window_to = null;
  }

  // Budget: only after a word that says it is a limit
  const budget = t.match(
    / (?:under|below|max|maximum|not more than|no pass|less than|at most|within) (?:of )?₦? ?(\d+(?:\.\d+)?) ?(k|m|million)? /,
  );
  if (budget) {
    out.budget_max_naira = amount(budget[1]!, budget[2]);
    out.budget_min_naira = null;
    out.budget_basis = / (?:total|for everything|all in|whole (?:trip|stay)) /.test(t) ? 'whole_stay' : 'per_night';
  }

  // Property types
  const types = unique(findPhrases(t, TYPE_PHRASES).map((h) => h.value));
  if (types.length) out.property_types = types;

  // Tags: labels, slugs and synonyms
  const tagPhrases: [string, string][] = [];
  for (const tag of refs.tags) {
    for (const words of [tag.label, tag.slug.replace(/_/g, ' '), ...tag.synonyms]) tagPhrases.push([words, tag.slug]);
  }
  for (const hit of findPhrases(t, tagPhrases)) {
    const tag = refs.tagBySlug.get(hit.value)!;
    if (tag.kind === 'amenity') out.amenities = unique([...out.amenities, tag.slug as ParsedSearch['amenities'][number]]);
    else out.vibes = unique([...out.vibes, tag.slug as ParsedSearch['vibes'][number]]);
  }

  if (/ cheapest /.test(t)) out.sort = 'price_low';
  if (/ most expensive /.test(t)) out.sort = 'price_high';

  return out;
}
