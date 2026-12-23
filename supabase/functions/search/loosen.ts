// When nothing matches, loosen one thing at a time (docs/03-search.md, "Loosening").
// Each step keeps the steps before it; the search stops at the first step that finds stays.
// Never loosened: guests, dates, pets, events, power_24_7, ground_floor and security.
import type { ResolvedFilters } from '../_shared/search-contract.ts';
import { formatNaira } from '../_shared/money.ts';
import type { Refs } from './refs.ts';
import { AMENITY_WORDS } from './sentence.ts';

export interface LoosenStep {
  filters: ResolvedFilters;
  /** What changed, in words: "Raised the price limit to ₦180,000". */
  change: string;
}

/** Someone may truly depend on these, so they are never dropped. */
const KEPT_AMENITIES = new Set(['power_24_7', 'ground_floor', 'security']);

function list(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** Up by 20%, rounded up to whole naira. Integers only. */
function raise(kobo: number): number {
  return Math.ceil((kobo * 6) / 5 / 100) * 100;
}

export function loosenSteps(start: ResolvedFilters, refs: Refs): LoosenStep[] {
  const steps: LoosenStep[] = [];
  let f = start;

  // 1. Amenities, except the ones people depend on
  const dropped = f.amenities.filter((a) => !KEPT_AMENITIES.has(a));
  if (dropped.length) {
    f = { ...f, amenities: f.amenities.filter((a) => KEPT_AMENITIES.has(a)) };
    steps.push({ filters: f, change: `Left out ${list(dropped.map((a) => AMENITY_WORDS[a]))}` });
  }

  // 2. Price limit up by 20%, nightly or whole stay
  if (f.nightly_max_kobo !== null || f.total_max_kobo !== null) {
    const nightly = f.nightly_max_kobo === null ? null : raise(f.nightly_max_kobo);
    const total = f.total_max_kobo === null ? null : raise(f.total_max_kobo);
    f = { ...f, nightly_max_kobo: nightly, total_max_kobo: total };
    const change =
      total !== null && nightly !== null
        ? `Raised the price limit to ${formatNaira(nightly)} a night and ${formatNaira(total)} in total`
        : total !== null
          ? `Raised the total price limit to ${formatNaira(total)}`
          : `Raised the price limit to ${formatNaira(nightly!)}`;
    steps.push({ filters: f, change });
  }

  // 3. Each area widened to its parent
  const wider = [
    ...new Set(f.place_slugs.map((s) => refs.placeBySlug.get(s)?.parent_slug ?? s)),
  ];
  if (wider.join() !== f.place_slugs.join()) {
    f = { ...f, place_slugs: wider };
    const names = wider.map((s) => refs.placeBySlug.get(s)?.name ?? s);
    steps.push({ filters: f, change: `Searched all of ${list(names)}` });
  }

  // 4. Bedrooms down by one
  if (f.bedrooms_min !== null && f.bedrooms_min > 0) {
    const fewer = f.bedrooms_min - 1;
    f = { ...f, bedrooms_min: fewer === 0 ? null : fewer };
    steps.push({
      filters: f,
      change:
        fewer === 0
          ? 'Included stays with any number of bedrooms'
          : `Included stays with ${fewer} ${fewer === 1 ? 'bedroom' : 'bedrooms'}`,
    });
  }

  return steps;
}
