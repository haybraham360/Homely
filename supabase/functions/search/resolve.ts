// Step 3 of a search (docs/03-search.md): plain code turns what Claude (or the simple
// parser) read into filters the database can use. Nothing here invents a value: it only
// checks, converts and drops, and says so in a note.
import {
  AMENITIES,
  PROPERTY_TYPES,
  VIBES,
  type ParsedSearch,
  type ResolvedFilters,
} from '../_shared/search-contract.ts';
import { addDays, compareDates, isIsoDate, nightsBetween } from '../_shared/dates.ts';
import { findPlace, type Refs } from './refs.ts';

export const EMPTY_FILTERS: ResolvedFilters = Object.freeze({
  place_slugs: [],
  excluded_place_slugs: [],
  near_slug: null,
  check_in: null,
  check_out: null,
  window_from: null,
  window_to: null,
  nights: null,
  guests: null,
  bedrooms_min: null,
  beds_min: null,
  bathrooms_min: null,
  property_types: [],
  amenities: [],
  vibes: [],
  nightly_min_kobo: null,
  nightly_max_kobo: null,
  total_max_kobo: null,
  bounds: null,
  pets: false,
  events: false,
  smoking: false,
  sort: 'relevance',
  keywords: null,
}) as ResolvedFilters;

export type Outcome = 'results' | 'not_a_search' | 'place_not_covered';

export interface Resolved {
  outcome: Outcome;
  filters: ResolvedFilters;
  notes: string[];
}

interface Ctx {
  refs: Refs;
  today: string;
  current: ResolvedFilters | null;
}

const DEFAULT_NIGHTS = 2;
const MAX_NIGHTS = 90;
const MAX_WINDOW_DAYS = 366;
/** The contract's limit on place lists. */
const MAX_PLACES = 20;
/** ₦100 million a night is far beyond any real stay; anything above is a misread. */
const MAX_NAIRA = 100_000_000;

/** Whole number in range, else null. Out-of-range numbers are pulled to the nearest limit. */
function clamp(value: number | null, min: number, max: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  if (n < min) return null;
  return Math.min(n, max);
}

/** Like clamp, but tells the guest when a number was lowered to the limit. */
function capped(value: number | null, min: number, max: number, notes: string[], note: string): number | null {
  const n = clamp(value, min, max);
  if (n !== null && value !== null && Math.round(value) > max) notes.push(note);
  return n;
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function only<T extends string>(allowed: readonly T[], items: readonly string[]): T[] {
  return unique(items.filter((i): i is T => (allowed as readonly string[]).includes(i)));
}

/** Guest words go into notes, so keep them short and free of markup. */
function guestWords(text: string): string {
  return text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function validDate(value: string | null): string | null {
  return value !== null && isIsoDate(value) ? value : null;
}

interface DateFields {
  check_in: string | null;
  check_out: string | null;
  window_from: string | null;
  window_to: string | null;
  nights: number | null;
}

/** The date rules from docs/03. Shared by new searches and filters sent back by the phone. */
function fixDates(input: DateFields, today: string, notes: string[]): DateFields {
  let checkIn = validDate(input.check_in);
  let checkOut = validDate(input.check_out);
  let windowFrom = validDate(input.window_from);
  let windowTo = validDate(input.window_to);
  let nights = capped(input.nights, 1, MAX_NIGHTS, notes, `Stays can be up to ${MAX_NIGHTS} nights, so we searched for ${MAX_NIGHTS}.`);

  const unreadable =
    (input.check_in !== null && checkIn === null) || (input.check_out !== null && checkOut === null);
  if (unreadable) {
    checkIn = null;
    checkOut = null;
    notes.push("We couldn't read those dates, so we left them out.");
  }

  if (checkOut !== null && checkIn === null) {
    checkOut = null;
    notes.push('Add a check-in date to search by dates.');
  }

  if (checkIn !== null && compareDates(checkIn, today) < 0) {
    checkIn = null;
    checkOut = null;
    notes.push('Those dates have passed, so we left them out.');
  }

  if (checkIn !== null && checkOut !== null) {
    const stay = nightsBetween(checkIn, checkOut);
    if (stay < 1) {
      checkIn = null;
      checkOut = null;
      notes.push('Check-out must be after check-in, so we left the dates out.');
    } else if (stay > MAX_NIGHTS) {
      checkIn = null;
      checkOut = null;
      notes.push(`Stays can be up to ${MAX_NIGHTS} nights, so we left the dates out.`);
    }
  }

  if (checkIn !== null && checkOut === null) {
    if (nights === null) {
      nights = DEFAULT_NIGHTS;
      notes.push('We searched for 2 nights. Change the dates if you need a different stay.');
    }
    checkOut = addDays(checkIn, nights);
  }

  if (checkIn !== null && checkOut !== null) {
    // Exact dates win. The database works the nights out from them.
    return { check_in: checkIn, check_out: checkOut, window_from: null, window_to: null, nights: null };
  }

  if (windowFrom === null || windowTo === null) {
    return { check_in: null, check_out: null, window_from: null, window_to: null, nights };
  }

  if (compareDates(windowTo, today) <= 0 || compareDates(windowTo, windowFrom) <= 0) {
    notes.push('Those dates have passed, so we left them out.');
    return { check_in: null, check_out: null, window_from: null, window_to: null, nights };
  }
  if (compareDates(windowFrom, today) < 0) windowFrom = today;
  if (nightsBetween(windowFrom, windowTo) > MAX_WINDOW_DAYS) {
    notes.push('We can search up to a year ahead, so we left the dates out.');
    return { check_in: null, check_out: null, window_from: null, window_to: null, nights };
  }
  nights ??= DEFAULT_NIGHTS;
  if (nightsBetween(windowFrom, windowTo) < nights) {
    notes.push(`Those dates are too short for ${nights} nights, so we left them out.`);
    return { check_in: null, check_out: null, window_from: null, window_to: null, nights };
  }
  return { check_in: null, check_out: null, window_from: windowFrom, window_to: windowTo, nights };
}

function knownSlugs(refs: Refs, slugs: readonly string[]): string[] {
  return unique(slugs.filter((s) => refs.placeBySlug.has(s)));
}

function moonNote(refs: Refs, checkIn: string | null, checkOut: string | null): string | null {
  if (checkIn === null || checkOut === null) return null;
  const event = refs.events.find(
    (e) => e.is_tentative && e.starts_on === checkIn && e.ends_on === checkOut,
  );
  return event ? `${event.name} dates depend on the moon, so they may move by a day or two.` : null;
}

/**
 * Filters sent back by the phone (a tapped edit, a follow-up or the next page).
 * The shape is already checked by Zod; this applies today's date and our place list.
 */
export function checkFilters(
  filters: ResolvedFilters,
  ctx: { refs: Refs; today: string },
): { filters: ResolvedFilters; notes: string[] } {
  const notes: string[] = [];
  const dates = fixDates(filters, ctx.today, notes);
  const near = filters.near_slug !== null && ctx.refs.placeBySlug.has(filters.near_slug) ? filters.near_slug : null;
  // A total limit means nothing without a length of stay.
  let totalMax = filters.total_max_kobo;
  const hasNights = dates.nights !== null || (dates.check_in !== null && dates.check_out !== null);
  if (totalMax !== null && !hasNights) {
    totalMax = null;
    notes.push('Tell us how many nights so we can check your total budget.');
  }
  let nightlyMin = filters.nightly_min_kobo;
  if (nightlyMin !== null && filters.nightly_max_kobo !== null && nightlyMin > filters.nightly_max_kobo) {
    nightlyMin = null;
    notes.push('The lowest price was above the highest, so we kept only the highest.');
  }
  return {
    filters: {
      ...filters,
      ...dates,
      total_max_kobo: totalMax,
      nightly_min_kobo: nightlyMin,
      place_slugs: knownSlugs(ctx.refs, filters.place_slugs),
      property_types: unique(filters.property_types),
      amenities: unique(filters.amenities),
      vibes: unique(filters.vibes),
      excluded_place_slugs: knownSlugs(ctx.refs, filters.excluded_place_slugs),
      near_slug: near,
      keywords: filters.keywords?.replace(/[<>]/g, '').trim() || null,
    },
    notes,
  };
}

export function resolveParsed(parsed: ParsedSearch, ctx: Ctx): Resolved {
  const { refs, today, current } = ctx;

  if (parsed.intent === 'not_a_search') {
    return { outcome: 'not_a_search', filters: current ?? EMPTY_FILTERS, notes: [] };
  }

  const notes: string[] = [];

  // Places
  const placeSlugs: string[] = [];
  const uncovered: string[] = [];
  let near: string | null = null;
  let unknownNear: string | null = null;
  for (const words of parsed.places) {
    const place = findPlace(refs, words);
    if (place === null) {
      const name = guestWords(words);
      if (name) uncovered.push(name);
    } else if (place.kind === 'landmark') {
      near ??= place.slug;
    } else {
      placeSlugs.push(place.slug);
    }
  }
  if (parsed.near !== null) {
    const place = findPlace(refs, parsed.near);
    if (place === null) {
      unknownNear = guestWords(parsed.near) || null;
    } else {
      near = place.slug;
    }
  }
  const excluded: string[] = [];
  for (const words of parsed.excluded_places) {
    const place = findPlace(refs, words);
    if (place !== null && place.kind !== 'landmark') {
      excluded.push(place.slug);
    } else if (place === null && guestWords(words)) {
      notes.push(`We couldn't find ${guestWords(words)} on our map, so we couldn't leave it out.`);
    }
  }

  // Nothing we know of was named, but something we don't was: say we don't cover it.
  let notCovered: string | null = null;
  if (placeSlugs.length === 0 && near === null && uncovered.length > 0) {
    notCovered = `We don't have stays in ${uncovered.join(' or ')} yet. Try one of these cities.`;
    if (unknownNear !== null) notes.push(`We couldn't find ${unknownNear} on our map, so we searched without it.`);
  } else if (placeSlugs.length === 0 && near === null && unknownNear !== null) {
    // A landmark we don't know may well be in an area we cover, so don't say we don't cover it.
    notCovered = `We couldn't find ${unknownNear} on our map. Try an area or city.`;
  } else {
    if (uncovered.length > 0) notes.push(`We don't have stays in ${uncovered.join(' or ')} yet, so we left it out.`);
    if (unknownNear !== null) notes.push(`We couldn't find ${unknownNear} on our map, so we searched without it.`);
  }

  // Dates
  const dates = fixDates(parsed, today, notes);
  const moon = moonNote(refs, dates.check_in, dates.check_out);
  if (moon) notes.push(moon);

  // Money: naira from the guest, kobo for the database
  let min = clamp(parsed.budget_min_naira, 1, MAX_NAIRA);
  const max = clamp(parsed.budget_max_naira, 1, MAX_NAIRA);
  if (min !== null && max !== null && min > max) {
    min = null;
    notes.push('The lowest price was above the highest, so we kept only the highest.');
  }
  let nightlyMin: number | null = null;
  let nightlyMax: number | null = null;
  let totalMax: number | null = null;
  if (parsed.budget_basis === 'whole_stay') {
    const stayNights =
      dates.check_in !== null && dates.check_out !== null
        ? nightsBetween(dates.check_in, dates.check_out)
        : dates.nights;
    if (max !== null && stayNights !== null) {
      totalMax = max * 100;
    } else if (max !== null) {
      notes.push('Tell us how many nights so we can check your total budget.');
    }
  } else {
    nightlyMin = min === null ? null : min * 100;
    nightlyMax = max === null ? null : max * 100;
  }

  // What can't be filtered
  const cannot = unique(parsed.cannot_filter.map(guestWords).filter(Boolean)).slice(0, 5);
  if (cannot.length > 0) {
    notes.push(`We can't check for: ${cannot.join(', ')}. Ask the host before you book.`);
  }

  const keywords = parsed.keywords?.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) || null;
  const guests = capped(parsed.guests, 1, 30, notes, 'We can search for up to 30 guests, so we searched for 30. Ask the host if everyone can stay.');
  const bedrooms = capped(parsed.bedrooms_min, 0, 15, notes, 'We can search for up to 15 bedrooms, so we searched for 15.');

  const filters: ResolvedFilters = {
    place_slugs: unique(placeSlugs).slice(0, MAX_PLACES),
    excluded_place_slugs: unique(excluded).slice(0, MAX_PLACES),
    near_slug: near,
    ...dates,
    guests,
    bedrooms_min: bedrooms,
    beds_min: clamp(parsed.beds_min, 1, 40),
    bathrooms_min: clamp(parsed.bathrooms_min, 1, 20),
    property_types: only(PROPERTY_TYPES, parsed.property_types),
    amenities: only(AMENITIES, parsed.amenities),
    vibes: only(VIBES, parsed.vibes),
    nightly_min_kobo: nightlyMin,
    nightly_max_kobo: nightlyMax,
    total_max_kobo: totalMax,
    // "Search this area" clears the place, so the map area stays only while no place is named.
    bounds: placeSlugs.length === 0 && near === null ? (current?.bounds ?? null) : null,
    pets: parsed.pets,
    events: parsed.events,
    smoking: parsed.smoking,
    sort: parsed.sort,
    keywords,
  };
  if (notCovered !== null) {
    // Keep the rest of the search and its notes, so the guest can pick a city and carry on.
    return { outcome: 'place_not_covered', filters, notes: [notCovered, ...notes] };
  }
  return { outcome: 'results', notes, filters };
}
