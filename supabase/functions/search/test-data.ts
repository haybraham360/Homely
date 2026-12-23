// Test helpers: the real reference lists from data/, and a blank parsed search.
import type { ParsedSearch } from '../_shared/search-contract.ts';
import { buildRefs } from './refs.ts';

function read<T>(file: string): T {
  return JSON.parse(Deno.readTextFileSync(new URL(`../../../data/${file}`, import.meta.url)));
}

export const refs = buildRefs(read('places.json'), read('tags.json'), read('calendar-events.json'));

/** Tuesday 22 December 2026, the date the eval cases use. */
export const TODAY = '2026-12-22';

export function parsed(over: Partial<ParsedSearch> = {}): ParsedSearch {
  return {
    intent: 'search',
    places: [],
    excluded_places: [],
    near: null,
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
    budget_min_naira: null,
    budget_max_naira: null,
    budget_basis: null,
    pets: false,
    events: false,
    smoking: false,
    sort: 'relevance',
    keywords: null,
    cannot_filter: [],
    ...over,
  };
}
