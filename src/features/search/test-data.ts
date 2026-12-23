// Shared test values for the search feature. Not used by the app itself.
import type { ListingRow, SearchResult } from './api';
import { EMPTY_FILTERS, withFilters } from './filters';

export const TODAY = '2026-12-22';

export { EMPTY_FILTERS };
export const filters = withFilters;

export function listing(over: Partial<ListingRow> = {}): ListingRow {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Quiet two-bedroom off Admiralty Way',
    property_type: 'apartment',
    area_slug: 'lekki-phase-1',
    area_name: 'Lekki Phase 1',
    max_guests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: 2,
    nightly_price_kobo: 13_500_000,
    total_kobo: null,
    tags: ['power_24_7', 'pool', 'wifi', 'security'],
    photo_path: 'samples/placeholder-building.svg',
    photo_alt: 'Drawing of a building. Sample stay, not a real photo.',
    public_lat: 6.44,
    public_lng: 3.47,
    ...over,
  };
}

export function response(over: Partial<SearchResult> = {}): SearchResult {
  return {
    outcome: 'results',
    filters: EMPTY_FILTERS,
    sentence: [{ text: 'anywhere in Nigeria', field: 'place' }],
    notes: [],
    loosened: [],
    used_fallback: false,
    total: 0,
    listings: [],
    ...over,
  };
}
