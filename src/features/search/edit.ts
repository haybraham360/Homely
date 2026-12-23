// Pure helpers for the editor sheets. Money stays integer kobo; dates stay YYYY-MM-DD.
import { addDays, compareDates } from '@/lib/dates';
import type { ResolvedFilters } from '@/lib/search-contract';

import type { Field } from './present';

export const FIELD_ORDER: Field[] = [
  'place',
  'dates',
  'guests',
  'rooms',
  'type',
  'price',
  'amenities',
  'vibes',
  'rules',
];

/** "Remove" in an editor: that part back to nothing. */
export function clearField(f: ResolvedFilters, field: Field): ResolvedFilters {
  switch (field) {
    case 'place':
      return { ...f, place_slugs: [], excluded_place_slugs: [], near_slug: null, bounds: null };
    case 'dates':
      return {
        ...f,
        check_in: null,
        check_out: null,
        window_from: null,
        window_to: null,
        nights: null,
      };
    case 'guests':
      return { ...f, guests: null };
    case 'rooms':
      return { ...f, bedrooms_min: null, beds_min: null, bathrooms_min: null };
    case 'type':
      return { ...f, property_types: [] };
    case 'price':
      return { ...f, nightly_min_kobo: null, nightly_max_kobo: null, total_max_kobo: null };
    case 'amenities':
      return { ...f, amenities: [] };
    case 'vibes':
      return { ...f, vibes: [] };
    case 'rules':
      return { ...f, pets: false, events: false, smoking: false };
  }
}

export function usesField(f: ResolvedFilters, field: Field): boolean {
  return JSON.stringify(clearField(f, field)) !== JSON.stringify(f);
}

/** The parts "Add" offers: those not in use yet. */
export function unusedFields(f: ResolvedFilters): Field[] {
  return FIELD_ORDER.filter((field) => !usesField(f, field));
}

/** The contract's ceiling on naira, the same as the server's. */
const MAX_NAIRA = 100_000_000;

/** Whole naira typed by the guest, as integer kobo. Blank, zero or unreadable is null. */
export function nairaToKobo(text: string): number | null {
  const digits = text.replace(/[₦,\s]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  const naira = Number(digits);
  if (naira < 1 || naira > MAX_NAIRA) return null;
  return naira * 100;
}

export function koboToNairaText(kobo: number | null): string {
  return kobo === null ? '' : String(Math.round(kobo / 100));
}

export type PriceBasis = 'per_night' | 'whole_stay';

/** One basis at a time: per night sets the nightly limits, whole stay sets the total. */
export function setPrice(
  f: ResolvedFilters,
  basis: PriceBasis,
  fromKobo: number | null,
  toKobo: number | null,
): ResolvedFilters {
  if (basis === 'whole_stay') {
    return { ...f, nightly_min_kobo: null, nightly_max_kobo: null, total_max_kobo: toKobo };
  }
  const min = fromKobo !== null && toKobo !== null && fromKobo > toKobo ? null : fromKobo;
  return { ...f, nightly_min_kobo: min, nightly_max_kobo: toKobo, total_max_kobo: null };
}

/** "I'm flexible" in a month: first possible check-in to last possible check-out. */
export function flexibleWindow(
  month: string,
  today: string,
): { window_from: string; window_to: string } {
  const first = `${month}-01`;
  let next = first;
  while (next.slice(0, 7) === month) next = addDays(next, 1);
  return { window_from: compareDates(first, today) < 0 ? today : first, window_to: next };
}

export function showLabel(count: number | undefined): string {
  if (count === undefined) return 'Show stays';
  if (count === 0) return 'No stays match';
  return `Show ${count} ${count === 1 ? 'stay' : 'stays'}`;
}
