// The search sentence (docs/03-search.md, "The sentence"). Built from the filters that were
// actually searched, never by Claude, so it always says what the database did.
// Order: vibes, rooms and type, place, dates, guests, price, amenities, rules.
import type { ResolvedFilters } from '../_shared/search-contract.ts';
import { formatDateRange } from '../_shared/dates.ts';
import { formatNaira } from '../_shared/money.ts';
import type { Refs } from './refs.ts';

type Field = 'place' | 'dates' | 'guests' | 'rooms' | 'type' | 'price' | 'amenities' | 'vibes' | 'rules';
export interface Part {
  text: string;
  field: Field | null;
}

type Vibe = ResolvedFilters['vibes'][number];
type Amenity = ResolvedFilters['amenities'][number];
type PropertyType = ResolvedFilters['property_types'][number];

/** How each vibe reads in front of a noun: "Quiet, beachside stays". */
export const VIBE_WORDS: Record<Vibe, string> = {
  quiet: 'quiet',
  romantic: 'romantic',
  family_friendly: 'family-friendly',
  luxury: 'high-end',
  simple_budget: 'simple, affordable',
  near_nightlife: 'lively',
  near_beach: 'beachside',
  sea_view: 'water-view',
  work_ready: 'work-ready',
  group_hangout: 'group-friendly',
};

/** How each amenity reads after "with": "with a swimming pool". */
export const AMENITY_WORDS: Record<Amenity, string> = {
  power_24_7: '24-hour power',
  generator: 'a generator',
  inverter_solar: 'an inverter or solar',
  wifi: 'Wi-Fi',
  air_conditioning: 'air conditioning',
  pool: 'a swimming pool',
  gym: 'a gym',
  kitchen: 'a kitchen',
  washing_machine: 'a washing machine',
  parking: 'parking',
  security: '24-hour security',
  gated_estate: 'a gated estate',
  elevator: 'a lift',
  ground_floor: 'ground floor rooms',
  smart_tv: 'a smart TV',
  workspace: 'a desk and chair',
  hot_water: 'hot water',
  balcony: 'a balcony',
  private_garden: 'a private garden',
  snooker_games: 'a games room',
};

export const TYPE_WORDS: Record<PropertyType, string> = {
  apartment: 'apartment',
  house: 'house',
  duplex: 'duplex',
  studio: 'studio',
  penthouse: 'penthouse',
  villa: 'villa',
  guesthouse: 'guesthouse',
  hotel_room: 'hotel room',
};

const MAX_AMENITIES = 3;

/** "a, b and c" */
function list(items: string[], joiner = 'and'): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${joiner} ${items.at(-1)}`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function placeName(refs: Refs, slug: string): string {
  return refs.placeBySlug.get(slug)?.name ?? slug;
}

export function buildSentence(f: ResolvedFilters, refs: Refs, today: string): Part[] {
  const parts: Part[] = [];
  const text = (t: string) => parts.push({ text: t, field: null });
  const part = (t: string, field: Field) => parts.push({ text: t, field });

  // Vibes, rooms and type
  const vibes = f.vibes.map((v) => VIBE_WORDS[v]);
  const rooms: string[] = [];
  if (f.bedrooms_min) rooms.push(`${f.bedrooms_min}-bedroom`);
  if (f.beds_min) rooms.push(`${f.beds_min}-bed`);
  if (f.bathrooms_min) rooms.push(`${f.bathrooms_min}-bathroom`);
  const types = f.property_types.map((t) => TYPE_WORDS[t]);

  const subject: Part[] = [];
  if (vibes.length) subject.push({ text: vibes.join(', '), field: 'vibes' });
  if (rooms.length) subject.push({ text: rooms.join(', '), field: 'rooms' });
  if (types.length) subject.push({ text: list(types, 'or'), field: 'type' });
  if (!rooms.length && !types.length) subject.push({ text: 'stays', field: null });
  subject.forEach((p, i) => {
    if (i > 0) text(' ');
    parts.push(p);
  });
  const first = parts[0]!;
  first.text = first.text.charAt(0).toUpperCase() + first.text.slice(1);

  // Place
  if (f.place_slugs.length) {
    text(' in ');
    part(list(f.place_slugs.map((s) => placeName(refs, s)), 'or'), 'place');
  }
  if (f.near_slug) {
    text(' near ');
    part(placeName(refs, f.near_slug), 'place');
  }
  if (!f.place_slugs.length && !f.near_slug) {
    if (f.bounds) {
      text(' in ');
      part('this map area', 'place');
    } else {
      text(' ');
      part('anywhere in Nigeria', 'place');
    }
  }
  if (f.excluded_place_slugs.length) {
    text(', not in ');
    part(list(f.excluded_place_slugs.map((s) => placeName(refs, s))), 'place');
  }

  // Dates
  if (f.check_in && f.check_out) {
    text(', ');
    part(formatDateRange(f.check_in, f.check_out, today), 'dates');
  } else if (f.window_from && f.window_to && f.nights) {
    text(', ');
    part(`${plural(f.nights, 'night')} within ${formatDateRange(f.window_from, f.window_to, today)}`, 'dates');
  } else if (f.nights) {
    text(', ');
    part(plural(f.nights, 'night'), 'dates');
  }

  // Guests
  if (f.guests) {
    text(', for ');
    part(plural(f.guests, 'guest'), 'guests');
  }

  // Price
  let price: string | null = null;
  if (f.total_max_kobo !== null) {
    price = `under ${formatNaira(f.total_max_kobo)} in total`;
  } else if (f.nightly_min_kobo !== null && f.nightly_max_kobo !== null) {
    price = `${formatNaira(f.nightly_min_kobo)}–${formatNaira(f.nightly_max_kobo)} a night`;
  } else if (f.nightly_max_kobo !== null) {
    price = `under ${formatNaira(f.nightly_max_kobo)} a night`;
  } else if (f.nightly_min_kobo !== null) {
    price = `from ${formatNaira(f.nightly_min_kobo)} a night`;
  }
  if (price) {
    text(', ');
    part(price, 'price');
  }

  // Amenities: at most three, then "and N more"
  if (f.amenities.length) {
    const words = f.amenities.map((a) => AMENITY_WORDS[a]);
    const shown = words.slice(0, MAX_AMENITIES);
    const more = words.length - shown.length;
    text(', with ');
    part(more > 0 ? `${shown.join(', ')} and ${more} more` : list(shown), 'amenities');
  }

  // Rules
  const rules = [f.pets && 'pets', f.events && 'events', f.smoking && 'smoking'].filter(
    (r): r is string => typeof r === 'string',
  );
  if (rules.length) {
    text(', ');
    part(`${list(rules)} allowed`, 'rules');
  }

  return parts;
}

/** The sentence as plain text, for tests and logs. */
export function sentenceText(parts: Part[]): string {
  return parts.map((p) => p.text).join('');
}
