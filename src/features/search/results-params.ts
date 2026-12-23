// The first request Results runs, from its route. Typed text only ever comes through the
// in-memory handoff from the Search screen; text written into a link is not run (see handoff.ts).
import { ResolvedFilters } from '@/lib/search-contract';

import { takeHandoff } from './handoff';
import type { SearchRequest } from './hooks';

export type ResultsParams = { s?: string; text?: string; filters?: string };

export function requestFromParams(params: ResultsParams): SearchRequest | null {
  const text = takeHandoff(params.s)?.trim().slice(0, 300) || null;
  let filters: ResolvedFilters | null = null;
  if (params.filters) {
    try {
      const parsed = ResolvedFilters.safeParse(JSON.parse(params.filters));
      if (parsed.success) filters = parsed.data;
    } catch {
      filters = null;
    }
  }
  if (text === null && filters === null) return null;
  return { text, filters, id: 0 };
}
