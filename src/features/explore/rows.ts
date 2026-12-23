// The home rows (docs/07, Explore). Fixed searches, run with filters only, so they never
// call Claude. Weekend rows use the coming Friday to Sunday.
import { formatDateRange, thisWeekend } from '@/lib/dates';
import type { ResolvedFilters } from '@/lib/search-contract';
import type { SearchInput } from '@/features/search/api';
import { withFilters } from '@/features/search/filters';

export type City = { slug: string; name: string };

export type HomeRow = {
  id: string;
  title: string;
  /** Which dates the totals are for, or null when the row has no dates. */
  caption: string | null;
  filters: ResolvedFilters;
};

/** Cities with a waterside landmark in our places. Other cities have no water row. */
const WATER_LANDMARKS: Record<string, string> = { lagos: 'landmark-beach-area' };

/** A row with fewer stays than this is hidden. */
export const MIN_ROW_STAYS = 3;

export function homeRows(city: City, today: string): HomeRow[] {
  const place = { place_slugs: [city.slug] };
  const weekend = thisWeekend(today);
  return [
    {
      id: 'weekend',
      title: `Free this weekend in ${city.name}`,
      caption: `Totals for ${formatDateRange(weekend.check_in, weekend.check_out, today)}`,
      filters: withFilters({ ...place, ...weekend }),
    },
    {
      id: 'family',
      title: 'Room for the whole family',
      caption: null,
      filters: withFilters({ ...place, bedrooms_min: 3, vibes: ['family_friendly'] }),
    },
    {
      id: 'power',
      title: '24-hour power under ₦80,000',
      caption: null,
      filters: withFilters({ ...place, amenities: ['power_24_7'], nightly_max_kobo: 8_000_000 }),
    },
    {
      id: 'work',
      title: 'Good for work trips',
      caption: null,
      filters: withFilters({ ...place, amenities: ['wifi'], vibes: ['work_ready'] }),
    },
    ...(WATER_LANDMARKS[city.slug]
      ? [
          {
            id: 'water',
            title: 'Close to the water',
            caption: null,
            // Vibes only change the order, so the water is a real filter: near a waterside landmark.
            filters: withFilters({
              ...place,
              near_slug: WATER_LANDMARKS[city.slug]!,
              vibes: ['sea_view'],
            }),
          },
        ]
      : []),
  ];
}

/** Rows are filters only: text is always null, so Claude is never called. */
export function rowRequest(row: HomeRow): SearchInput {
  return { text: null, filters: row.filters, offset: 0 };
}
