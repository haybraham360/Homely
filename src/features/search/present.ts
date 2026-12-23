// How search answers are shown: sentence pieces, notes, stay cards and error wording.
// Money comes from the database already worked out; this file only formats it.
import { nightsBetween } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import type { ResolvedFilters } from '@/lib/search-contract';
import { AMENITY_WORDS } from '@/lib/search-words';
import type { SentencePiece } from '@/ui/sentence-bar';
import type { StayCardData } from '@/ui/stay-card';

import type { ListingRow, SearchErrorCode, SearchResult } from './api';

export type Field = NonNullable<SearchResult['sentence'][number]['field']>;
type Amenity = ResolvedFilters['amenities'][number];

/** Names read by screen readers: "Price, under ₦150,000 a night. Double tap to change." */
export const FIELD_LABELS: Record<Field, string> = {
  place: 'Place',
  dates: 'Dates',
  guests: 'Guests',
  rooms: 'Rooms',
  type: 'Type',
  price: 'Price',
  amenities: 'Amenities',
  vibes: 'Vibes',
  rules: 'House rules',
};

/** The server's sentence as SentenceBar pieces. A field used twice gets a unique key. */
export function toPieces(sentence: SearchResult['sentence']): SentencePiece[] {
  const seen = new Set<string>();
  return sentence.map((part, i) => {
    if (part.field === null) return { kind: 'text', text: part.text };
    const key = seen.has(part.field) ? `${part.field}:${i}` : part.field;
    seen.add(part.field);
    return { kind: 'part', key, text: part.text, label: FIELD_LABELS[part.field] };
  });
}

export function fieldOf(key: string): Field {
  return key.split(':')[0] as Field;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

export const FALLBACK_LINE = 'We kept this search simple. Tap any part to correct it.';

/** Every line for the one Notice above the first stay. */
export function noticeLines(result: SearchResult): string[] {
  const lines: string[] = [];
  if (result.loosened.length > 0) {
    lines.push(`Nothing matched exactly, so we ${list(result.loosened.map(lowerFirst))}.`);
  }
  if (result.used_fallback) lines.push(FALLBACK_LINE);
  lines.push(...result.notes);
  return lines;
}

const ORDER_WORDS: Record<ResolvedFilters['sort'], string> = {
  relevance: 'best match first',
  price_low: 'lowest price first',
  price_high: 'highest price first',
};

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function countLine(total: number, sort: ResolvedFilters['sort']): string {
  return `${plural(total, 'stay')}, ${ORDER_WORDS[sort]}`;
}

/** The feature most worth showing on a home card, in this order. */
const HIGHLIGHTS: Amenity[] = ['power_24_7', 'pool', 'gym', 'private_garden', 'wifi'];

function amenityWord(a: Amenity): string {
  const words = AMENITY_WORDS[a].replace(/^an? /, '');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function rooms(row: ListingRow): string {
  return row.bedrooms === 0 ? 'Studio' : plural(row.bedrooms, 'bedroom');
}

/**
 * A stay for StayCard. 'large' (results) gives the area and the features that were asked for;
 * 'compact' (home rows) gives the rooms and one highlight.
 */
export function toStayCard(
  row: ListingRow,
  f: ResolvedFilters,
  size: 'large' | 'compact' = 'large',
): StayCardData {
  const has = (a: Amenity) => row.tags.includes(a);
  let details: string;
  if (size === 'compact') {
    const highlight = HIGHLIGHTS.find(has);
    details = [rooms(row), highlight ? lowerFirst(amenityWord(highlight)) : null]
      .filter(Boolean)
      .join(', ');
  } else {
    const asked = f.amenities.filter(has).map(amenityWord);
    const features = asked.length > 0 ? asked : [rooms(row)];
    if (f.guests !== null || asked.length === 0) features.push(`sleeps ${row.max_guests}`);
    details = `${row.area_name}. ${features.map((w, i) => (i === 0 ? w : lowerFirst(w))).join(', ')}`;
  }

  const dated = f.check_in !== null && f.check_out !== null && row.total_kobo !== null;
  const nights = dated ? nightsBetween(f.check_in!, f.check_out!) : 0;
  return {
    id: row.id,
    title: row.title,
    details,
    // Real photos arrive with hosting (Phase 10). Sample stays use the plain placeholder (docs/04).
    photos: [{ uri: null }],
    price: formatNaira(dated ? row.total_kobo! : row.nightly_price_kobo),
    priceCaption: !dated
      ? 'a night'
      : size === 'compact'
        ? 'total'
        : `for ${plural(nights, 'night')}, all fees included`,
    sample: row.photo_path?.startsWith('samples/') ?? false,
  };
}

/** The app's words for each search error (docs/06). The server's message is never shown. */
export function errorWords(code: SearchErrorCode): { title: string; message: string } {
  switch (code) {
    case 'offline':
      return {
        title: 'No connection',
        message: "You're offline. We'll load this when you're back.",
      };
    case 'rate_limited':
      return {
        title: 'Search limit reached',
        message: "You've searched a lot in a short time. Try again in a few minutes.",
      };
    case 'invalid_request':
      return {
        title: "Search didn't work",
        message: "We couldn't run that search. Change it and try again.",
      };
    case 'unavailable':
      return {
        title: "Search didn't work",
        message: 'Search is not working right now. Try again in a moment.',
      };
  }
}
