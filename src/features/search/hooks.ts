// Server data for search, through TanStack Query. Only a typed request ever reaches Claude;
// counts, home rows, edits and paging send filters only.
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { ResolvedFilters } from '@/lib/search-contract';
import { supabase } from '@/lib/supabase';

import { postSearch, SearchError, type SearchResult } from './api';
import { searchKeys } from './keys';
import { nextPage, type PageParam } from './paging';

export { PAGE_SIZE } from './paging';

/** One search the guest asked for. `id` changes on every new request, even an identical one. */
export type SearchRequest = { text: string | null; filters: ResolvedFilters | null; id: number };

export function useSearchResults(request: SearchRequest) {
  return useInfiniteQuery<
    SearchResult,
    SearchError,
    InfiniteData<SearchResult, PageParam>,
    readonly unknown[],
    PageParam
  >({
    queryKey: searchKeys.results(request.text, request.filters, request.id),
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      pageParam === null
        ? postSearch({ text: request.text, filters: request.filters, offset: 0 })
        : postSearch({ text: null, filters: pageParam.filters, offset: pageParam.offset }),
    getNextPageParam: (_last, pages) => nextPage(pages),
    // A typed search is asked once. Refetching it would read the text again.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    retry: false,
    // Keep the last answer on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

/** Waits until the value has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** "Show 3 stays": the count for edited filters, after a 300 ms pause. Never calls Claude. */
export function useStayCount(filters: ResolvedFilters, enabled: boolean) {
  const settled = useDebounced(filters, 300);
  return useQuery({
    queryKey: searchKeys.count(settled),
    queryFn: async () => (await postSearch({ text: null, filters: settled, offset: 0 })).total,
    enabled,
    staleTime: 60_000,
  });
}

export type Place = { slug: string; name: string; kind: string; parent_slug: string | null };

/** Our places, for the place editor, city choice and "place not covered". */
export function usePlaces() {
  return useQuery({
    queryKey: searchKeys.places,
    queryFn: async (): Promise<Place[]> => {
      const { data, error } = await supabase
        .from('places')
        .select('slug, name, kind, parent_slug')
        .order('name');
      if (error) throw new SearchError('unavailable');
      return data;
    },
    staleTime: 24 * 60 * 60_000,
  });
}
