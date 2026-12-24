// The simple parser, used when Claude is unavailable, slow, over the daily limit or gives
// an answer we can't use (docs/03-search.md, "When Claude is unavailable").
// It only reads what is plainly written: places and their other names, "N bedroom",
// "under/max/no pass N", "N guests", "N nights", "tonight", "tomorrow" and tag words.
// "with my dog", "party", "smoking". It never guesses, so the worst case is a broader search,
// and it says when dates were written that it couldn't read.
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

/** House rules people may truly depend on. "party of 6" is a number of guests. */
const RULES: ['pets' | 'events' | 'smoking', RegExp][] = [
  ['pets', / (?:pets?|dogs?|cats?|puppy|puppies|kittens?) /g],
  ['events', / (?:party(?! of )|parties|events?|wedding|owambe) /g],
  ['smoking', / (?:smoking|smokers?|smoke) /g],
];

/** Dates we can see but not read: "31st dec", "26-29 dec", "3/1", "next friday", "christmas". */
const UNREAD_DATES = new RegExp(
  ' (?:\\d{1,2}(?:st|nd|rd|th)' +
    '|jan(?:uary)?|feb(?:ruary)?|april|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?' +
    '|(?:march|may|mar|apr|jun|jul) \\d{1,2}|\\d{1,2} (?:march|may|mar|apr|jun|jul)' +
    '|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekends?|(?:next|nxt|this) (?:week|wk|month)' +
    '|christmas|xmas|new years?|easter|sallah|detty december) ',
);
const SLASH_DATE = /(?<![\d/])(?!24\/7(?!\d))\d{1,2}\/\d{1,2}(?!\d)/;
export const DATES_NOTE = "We couldn't read the dates. Tap to add them.";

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

/**
 * Tag synonyms that are everyday words with another meaning ("budget 600k" is money,
 * "outside lagos" is a place). The simple parser skips them; Claude reads them in context.
 */
const AMBIGUOUS_TAG_WORDS = new Set(['budget', 'outside']);

/** Words that leave out what comes next: "not on the island", "no gen", "no be lekki". */
const NEGATIONS = new Set(['not', 'no', 'without', 'except']);
/** Phrases that start with a negation word but are not one: "no pass 80k", "not more than". */
const NOT_NEGATIONS = new Set(['pass', 'more']);
/** Small words allowed between "not" and the thing left out. */
const FILLERS = new Set(['on', 'the', 'in', 'at', 'near', 'around', 'inside', 'a', 'an', 'any', 'be', 'from']);

/**
 * Whether a match at `at` is left out: a negation word comes straight before it, with only
 * small words between. So "no wahala, lekki" and "not too expensive lekki" keep Lekki.
 */
function negated(text: string, at: number): boolean {
  const before = text.slice(0, at + 1).trim().split(' ');
  for (let i = before.length - 1; i >= 0 && i >= before.length - 4; i--) {
    const word = before[i]!;
    if (NEGATIONS.has(word)) return !NOT_NEGATIONS.has(before[i + 1] ?? '');
    if (!FILLERS.has(word)) return false;
  }
  return false;
}

/** After "within", a number then these words is a distance: "within 500m of the beach". */
const DISTANCE_WORDS = new Set(['of', 'from', 'to', 'walk', 'walking', 'away', 'drive', 'radius']);

const NOT_MONEY = '(?:guests?|people|persons?|adults?|kids?|children|nights?|bed(?:room)?s?|bdrms?|br|rooms?|bath(?:room)?s?) ';

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

/** The note to show with a simple reading, or null. */
export function unreadDates(text: string): string | null {
  const t = clean(text);
  return !/ (?:tonight|tomorrow|tmrw|tmr) /.test(t) && (UNREAD_DATES.test(t) || SLASH_DATE.test(text)) ? DATES_NOTE : null;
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
  const placeHits = findPhrases(t, placePhrases);
  const places = placeHits.filter((h) => !negated(t, h.at)).map((h) => refs.placeBySlug.get(h.value)!);
  const left = placeHits.filter((h) => negated(t, h.at)).map((h) => refs.placeBySlug.get(h.value)!);
  const leftOut = unique(left.filter((p) => p.kind !== 'landmark').map((p) => p.slug));
  if (leftOut.length) out.excluded_places = unique([...out.excluded_places, ...leftOut]);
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
  const guests = t.match(new RegExp(` ${N} (?:guests?|people|persons?|pax|of us) `));
  const adults = t.match(new RegExp(` ${N} adults? `));
  const kids = t.match(new RegExp(` ${N} (?:kids?|children|child|pikin|pickin) `));
  // Babies don't count towards guests, so "1 infant" is ignored.
  if (guests) out.guests = toNumber(guests[1]!);
  else if (adults || kids) out.guests = (adults ? toNumber(adults[1]!) : 0) + (kids ? toNumber(kids[1]!) : 0);
  const nights = t.match(new RegExp(` ${N} (?:nights?|nites?|days) `));
  if (nights) out.nights = toNumber(nights[1]!);

  // Dates
  if (/ tonight /.test(t)) {
    out.check_in = today;
    out.check_out = addDays(today, 1);
    out.window_from = null;
    out.window_to = null;
  } else if (/ (?:next|day after) (?:tomorrow|tmrw|tmr) /.test(t)) {
    out.check_in = addDays(today, 2);
    out.check_out = null;
    out.window_from = null;
    out.window_to = null;
  } else if (/ (?:tomorrow|tmrw|tmr) /.test(t)) {
    out.check_in = addDays(today, 1);
    out.check_out = null;
    out.window_from = null;
    out.window_to = null;
  }

  // Budget: only after a word that says it is a limit, and only when it looks like money
  // (₦, k, m or at least 1,000), never a count ("max 4 guests").
  const budget = [
    ...t.matchAll(
      new RegExp(
        ` (?:under|below|max|maximum|not more than|no pass|less than|at most|within) (?:of )?(₦)? ?(\\d+(?:\\.\\d+)?) ?(k|m|million)? (?!${NOT_MONEY})(?=(\\S*))`,
        'g',
      ),
    ),
  ]
    .filter((m) => !(m[3] === 'm' && DISTANCE_WORDS.has(m[4] ?? '')))
    .find((m) => m[1] !== undefined || m[3] !== undefined || Number(m[2]) >= 1000);
  if (budget) {
    out.budget_max_naira = amount(budget[2]!, budget[3]);
    out.budget_min_naira = null;
    out.budget_basis = / (?:total|for everything|all in|whole (?:trip|stay)) /.test(t) ? 'whole_stay' : 'per_night';
  }

  // Property types
  const types = unique(findPhrases(t, TYPE_PHRASES).map((h) => h.value));
  if (types.length) out.property_types = types;

  // Tags: labels, slugs and synonyms
  const tagPhrases: [string, string][] = [];
  for (const tag of refs.tags) {
    for (const words of [tag.label, tag.slug.replace(/_/g, ' '), ...tag.synonyms]) {
      if (!AMBIGUOUS_TAG_WORDS.has(words)) tagPhrases.push([words, tag.slug]);
    }
  }
  for (const hit of findPhrases(t, tagPhrases)) {
    if (negated(t, hit.at)) continue;
    const tag = refs.tagBySlug.get(hit.value)!;
    if (tag.kind === 'amenity') out.amenities = unique([...out.amenities, tag.slug as ParsedSearch['amenities'][number]]);
    else out.vibes = unique([...out.vibes, tag.slug as ParsedSearch['vibes'][number]]);
  }

  for (const [rule, words] of RULES) {
    if ([...t.matchAll(words)].some((m) => !negated(t, m.index) && !t.slice(0, m.index + 1).endsWith(' non '))) out[rule] = true;
  }

  if (/ cheapest /.test(t)) out.sort = 'price_low';
  if (/ most expensive /.test(t)) out.sort = 'price_high';

  return out;
}
