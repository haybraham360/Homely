// Filters the app builds itself: home rows, editors and "Remove". Same shape the server returns.
import type { ResolvedFilters } from '@/lib/search-contract';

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

export function withFilters(over: Partial<ResolvedFilters> = {}): ResolvedFilters {
  return { ...EMPTY_FILTERS, ...over };
}
