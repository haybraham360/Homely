// The stay route's params. Filters come from Results or a home row, so "Matches your search"
// and the dates can follow the search. Anything that doesn't parse is ignored.
import { ResolvedFilters } from '@/lib/search-contract';

export type StayParams = { id?: string; filters?: string };

export function filtersFromParam(raw: string | undefined): ResolvedFilters | null {
  if (!raw) return null;
  try {
    const parsed = ResolvedFilters.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** For router.push: the filters a stay was found with. */
export function stayHref(id: string, filters: ResolvedFilters | null) {
  return {
    pathname: '/stay/[id]' as const,
    params: filters ? { id, filters: JSON.stringify(filters) } : { id },
  };
}
