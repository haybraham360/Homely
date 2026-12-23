// The search contract (docs/03-search.md). One copy, used by the search Edge Function
// and re-exported to the app from src/lib/search-contract.ts.
import { z } from 'zod';

const isoDate = z.string().describe('YYYY-MM-DD');

export const PROPERTY_TYPES = ['apartment', 'house', 'duplex', 'studio', 'penthouse', 'villa', 'guesthouse', 'hotel_room'] as const;
export const AMENITIES = ['power_24_7', 'generator', 'inverter_solar', 'wifi', 'air_conditioning', 'pool', 'gym', 'kitchen',
  'washing_machine', 'parking', 'security', 'gated_estate', 'elevator', 'ground_floor', 'smart_tv', 'workspace', 'hot_water',
  'balcony', 'private_garden', 'snooker_games'] as const;
export const VIBES = ['quiet', 'romantic', 'family_friendly', 'luxury', 'simple_budget', 'near_nightlife', 'near_beach',
  'sea_view', 'work_ready', 'group_hangout'] as const;

/** 1. What Claude returns. Every key is always present; "not mentioned" is null or []. */
export const ParsedSearch = z.object({
  intent: z.enum(['search', 'not_a_search']),
  places: z.array(z.string()).describe('Places to stay in, as slugs from the place list, or the guest\'s own words if none match'),
  excluded_places: z.array(z.string()),
  near: z.string().nullable().describe('Landmark slug, only for "near X" or "close to X"'),
  check_in: isoDate.nullable(),
  check_out: isoDate.nullable(),
  window_from: isoDate.nullable().describe('Flexible dates only: first possible check-in'),
  window_to: isoDate.nullable().describe('Flexible dates only: last possible check-out'),
  nights: z.number().int().nullable(),
  guests: z.number().int().nullable().describe('Adults plus children, not infants'),
  bedrooms_min: z.number().int().nullable(),
  beds_min: z.number().int().nullable(),
  bathrooms_min: z.number().int().nullable(),
  property_types: z.array(z.enum(PROPERTY_TYPES)),
  amenities: z.array(z.enum(AMENITIES)).describe('Requirements. A stay without one is excluded'),
  vibes: z.array(z.enum(VIBES)).describe('Preferences. Used for ranking only'),
  budget_min_naira: z.number().int().nullable(),
  budget_max_naira: z.number().int().nullable(),
  budget_basis: z.enum(['per_night', 'whole_stay']).nullable(),
  pets: z.boolean(),
  events: z.boolean(),
  smoking: z.boolean(),
  sort: z.enum(['relevance', 'price_low', 'price_high']),
  keywords: z.string().nullable().describe('Leftover words worth matching in descriptions'),
  cannot_filter: z.array(z.string()).describe('Requests we have no data for, in the guest\'s words'),
});
export type ParsedSearch = z.infer<typeof ParsedSearch>;

/** 2. What the server builds from it, after checks. This is the JSON passed to search_listings(). */
export const ResolvedFilters = z.object({
  place_slugs: z.array(z.string()).max(20),
  excluded_place_slugs: z.array(z.string()).max(20),
  near_slug: z.string().nullable(),
  check_in: isoDate.nullable(),
  check_out: isoDate.nullable(),
  window_from: isoDate.nullable(),
  window_to: isoDate.nullable(),
  nights: z.number().int().min(1).max(90).nullable(),
  guests: z.number().int().min(1).max(30).nullable(),
  bedrooms_min: z.number().int().min(0).max(15).nullable(),
  beds_min: z.number().int().min(1).max(40).nullable(),
  bathrooms_min: z.number().int().min(1).max(20).nullable(),
  property_types: z.array(z.enum(PROPERTY_TYPES)).max(20),
  amenities: z.array(z.enum(AMENITIES)).max(20),
  vibes: z.array(z.enum(VIBES)).max(20),
  nightly_min_kobo: z.number().int().nullable(),
  nightly_max_kobo: z.number().int().nullable(),
  total_max_kobo: z.number().int().nullable().describe('Whole-stay limit, all fees included'),
  // A real area on the globe, north above south and east of west (no map in Nigeria crosses 180°).
  bounds: z.object({
    north: z.number().min(-90).max(90),
    south: z.number().min(-90).max(90),
    east: z.number().min(-180).max(180),
    west: z.number().min(-180).max(180),
  }).refine((b) => b.north > b.south && b.east > b.west, 'Not a map area')
    .nullable().describe('Set by "Search this area" on the map'),
  pets: z.boolean(),
  events: z.boolean(),
  smoking: z.boolean(),
  sort: z.enum(['relevance', 'price_low', 'price_high']),
  keywords: z.string().max(100).nullable(),
});
export type ResolvedFilters = z.infer<typeof ResolvedFilters>;

/** 3. One tappable piece of the search sentence. Plain text has field: null. */
export const SentencePart = z.object({
  text: z.string(),
  field: z.enum(['place', 'dates', 'guests', 'rooms', 'type', 'price', 'amenities', 'vibes', 'rules']).nullable(),
});

/** 4. POST /functions/v1/search */
export const SearchRequest = z.object({
  text: z.string().trim().min(1).max(300).nullable(),   // null when only filters or the page changed
  filters: ResolvedFilters.nullable(),                  // current filters: a follow-up, a tapped edit, or paging
  offset: z.number().int().min(0).max(1000).default(0),       // 50 pages
}).refine((r) => r.text !== null || r.filters !== null, 'Send text, filters, or both');

export const SearchResponse = z.object({
  outcome: z.enum(['results', 'nothing_found', 'not_a_search', 'place_not_covered']),
  filters: ResolvedFilters,
  sentence: z.array(SentencePart),
  notes: z.array(z.string()),                           // e.g. "We can't check for: near good schools"
  loosened: z.array(z.string()),                        // e.g. "Raised the price limit to ₦120,000"
  used_fallback: z.boolean(),
  total: z.number().int(),
  listings: z.array(z.unknown()),                       // rows from search_listings()
});
