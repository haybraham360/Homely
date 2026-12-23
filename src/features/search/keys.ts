// Query keys for search. One place, so screens share cached answers.
import type { ResolvedFilters } from '@/lib/search-contract';

export const searchKeys = {
  all: ['search'] as const,
  /** A search from text and/or filters. Text searches are never refetched by themselves. */
  results: (text: string | null, filters: ResolvedFilters | null, id: number) =>
    ['search', 'results', text, filters, id] as const,
  /** "Show 3 stays" in an editor: filters only. */
  count: (filters: ResolvedFilters) => ['search', 'count', filters] as const,
  /** A home row: filters only. */
  row: (filters: ResolvedFilters) => ['search', 'row', filters] as const,
  places: ['places'] as const,
};
