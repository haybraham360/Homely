// Paging through search results. Pure, so it can be tested without the network.
import type { ResolvedFilters } from '@/lib/search-contract';

import type { SearchResult } from './api';

export const PAGE_SIZE = 20;

export type PageParam = { offset: number; filters: ResolvedFilters } | null;

/** The next page repeats the first page's filters, with no text, so paging never calls Claude. */
export function nextPage(pages: SearchResult[]): PageParam | undefined {
  const first = pages[0];
  const last = pages.at(-1);
  if (!first || !last) return undefined;
  const loaded = pages.reduce((sum, page) => sum + page.listings.length, 0);
  if (last.listings.length < PAGE_SIZE || loaded >= first.total) return undefined;
  return { offset: loaded, filters: first.filters };
}
