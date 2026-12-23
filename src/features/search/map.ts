// The map view's plain logic: where to look, which pins to group, and "Search this area".
// The map shows exactly the stays the list has loaded; nothing here fetches.
import type { ResolvedFilters } from '@/lib/search-contract';

import type { ListingRow } from './api';

export type Region = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};
export type Bounds = NonNullable<ResolvedFilters['bounds']>;

/** Lagos, for a search with no stays to show. */
export const DEFAULT_REGION: Region = {
  latitude: 6.5244,
  longitude: 3.3792,
  latitudeDelta: 0.35,
  longitudeDelta: 0.35,
};

const MIN_DELTA = 0.03;
const PADDING = 1.4;

export function regionFor(rows: readonly ListingRow[]): Region {
  if (rows.length === 0) return DEFAULT_REGION;
  const lats = rows.map((r) => r.public_lat);
  const lngs = rows.map((r) => r.public_lng);
  const north = Math.max(...lats);
  const south = Math.min(...lats);
  const east = Math.max(...lngs);
  const west = Math.min(...lngs);
  return {
    latitude: (north + south) / 2,
    longitude: (east + west) / 2,
    latitudeDelta: Math.max((north - south) * PADDING, MIN_DELTA),
    longitudeDelta: Math.max((east - west) * PADDING, MIN_DELTA),
  };
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

export function boundsOf(region: Region): Bounds {
  return {
    north: round(Math.min(90, region.latitude + region.latitudeDelta / 2)),
    south: round(Math.max(-90, region.latitude - region.latitudeDelta / 2)),
    east: round(Math.min(180, region.longitude + region.longitudeDelta / 2)),
    west: round(Math.max(-180, region.longitude - region.longitudeDelta / 2)),
  };
}

/**
 * "Search this area": sets the bounds and clears the place (docs/07, Map), including any
 * "not in X", the same as removing the place in its editor.
 */
export function searchThisArea(filters: ResolvedFilters, bounds: Bounds): ResolvedFilters {
  return { ...filters, place_slugs: [], excluded_place_slugs: [], near_slug: null, bounds };
}

/** Below about street level, tapping a group picks its first stay instead of zooming again. */
const CLOSEST_DELTA = 0.005;

export function canZoomInto(region: Region): boolean {
  return region.latitudeDelta > CLOSEST_DELTA;
}

/** True once the map has moved or zoomed by more than a nudge. */
export function movedEnough(from: Region, to: Region): boolean {
  const shift =
    Math.abs(to.latitude - from.latitude) / from.latitudeDelta +
    Math.abs(to.longitude - from.longitude) / from.longitudeDelta;
  const zoom = Math.abs(Math.log(to.latitudeDelta / from.latitudeDelta));
  return shift > 0.15 || zoom > 0.3;
}

/** The price on a pin: the database total with dates, else the nightly price. */
export function pinPrice(row: ListingRow): number {
  return row.total_kobo ?? row.nightly_price_kobo;
}

export type PinGroup = {
  key: string;
  ids: string[];
  latitude: number;
  longitude: number;
};

/** Pins closer than about an eighth of the screen share one group pin. */
const CELLS_ACROSS = 8;

/** The chosen stay always gets its own pin, so it can show as chosen. */
export function groupPins(
  rows: readonly ListingRow[],
  region: Region,
  chosen: string | null = null,
): PinGroup[] {
  const cellLat = region.latitudeDelta / CELLS_ACROSS;
  const cellLng = region.longitudeDelta / CELLS_ACROSS;
  const cells = new Map<string, ListingRow[]>();
  for (const row of rows) {
    if (row.id === chosen) {
      cells.set(`chosen:${row.id}`, [row]);
      continue;
    }
    const key = `${Math.floor(row.public_lat / cellLat)}:${Math.floor(row.public_lng / cellLng)}`;
    cells.set(key, [...(cells.get(key) ?? []), row]);
  }
  return [...cells.values()].map((members) => ({
    key: members.map((m) => m.id).join(','),
    ids: members.map((m) => m.id),
    latitude: members.reduce((s, m) => s + m.public_lat, 0) / members.length,
    longitude: members.reduce((s, m) => s + m.public_lng, 0) / members.length,
  }));
}
