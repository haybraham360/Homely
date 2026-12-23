// Current filters, turned back into the words-level shape Claude and the simple parser use.
// Used for follow-ups ("make it 3 bedrooms") so the reader can keep what still applies.
import type { ParsedSearch, ResolvedFilters } from '../_shared/search-contract.ts';

export function filtersToParsed(f: ResolvedFilters): ParsedSearch {
  const whole = f.total_max_kobo !== null;
  const max = whole ? f.total_max_kobo : f.nightly_max_kobo;
  const min = whole ? null : f.nightly_min_kobo;
  return {
    intent: 'search',
    places: [...f.place_slugs],
    excluded_places: [...f.excluded_place_slugs],
    near: f.near_slug,
    check_in: f.check_in,
    check_out: f.check_out,
    window_from: f.window_from,
    window_to: f.window_to,
    nights: f.nights,
    guests: f.guests,
    bedrooms_min: f.bedrooms_min,
    beds_min: f.beds_min,
    bathrooms_min: f.bathrooms_min,
    property_types: [...f.property_types],
    amenities: [...f.amenities],
    vibes: [...f.vibes],
    // Whole naira: the resolver turns these back into the same kobo.
    budget_min_naira: min === null ? null : Math.round(min / 100),
    budget_max_naira: max === null ? null : Math.round(max / 100),
    budget_basis: max === null && min === null ? null : whole ? 'whole_stay' : 'per_night',
    pets: f.pets,
    events: f.events,
    smoking: f.smoking,
    sort: f.sort,
    keywords: f.keywords,
    cannot_filter: [],
  };
}

/** Only the fields that are set, for the prompt's "Current filters". */
export function compactParsed(p: Partial<ParsedSearch>): Partial<ParsedSearch> {
  return Object.fromEntries(
    Object.entries(p).filter(
      ([key, v]) =>
        key !== 'intent' &&
        v !== null &&
        v !== false &&
        !(Array.isArray(v) && v.length === 0) &&
        !(key === 'sort' && v === 'relevance'),
    ),
  ) as Partial<ParsedSearch>;
}
