// Calls the search Edge Function (docs/05-api.md). The publishable key goes in `apikey`;
// `Authorization` is only ever a signed-in person's token, so signed-in people get their own limit.
import { z } from 'zod';

import { getEnv } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { wholeFetch } from '@/lib/timed-fetch';
import { ResolvedFilters, SearchResponse } from '@/lib/search-contract';

/** One stay from search_listings(). Only the fields the app uses. */
export const ListingRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  property_type: z.string(),
  area_slug: z.string(),
  area_name: z.string(),
  max_guests: z.number(),
  bedrooms: z.number(),
  beds: z.number(),
  bathrooms: z.number(),
  nightly_price_kobo: z.number().int(),
  /** Null when the search has no dates. Worked out in the database, never here. */
  total_kobo: z.number().int().nullable(),
  tags: z.array(z.string()),
  photo_path: z.string().nullable(),
  photo_alt: z.string().nullable(),
  public_lat: z.number(),
  public_lng: z.number(),
});
export type ListingRow = z.infer<typeof ListingRowSchema>;

const Result = SearchResponse.extend({ listings: z.array(ListingRowSchema) });
export type SearchResult = z.infer<typeof Result>;

export type SearchInput = {
  text: string | null;
  filters: ResolvedFilters | null;
  offset?: number;
};

/** What went wrong, in the app's own terms. The server's message is never shown. */
export type SearchErrorCode = 'offline' | 'rate_limited' | 'invalid_request' | 'unavailable';

export class SearchError extends Error {
  constructor(readonly code: SearchErrorCode) {
    super(`Search failed: ${code}`);
    this.name = 'SearchError';
  }
}

/** Claude has 5 seconds, plus the database and the trip there and back. */
const TIMEOUT_MS = 15_000;

type Deps = {
  fetchFn?: typeof fetch;
  url?: string;
  publishableKey?: string;
  /** A signed-in person's access token, when there is one. */
  accessToken?: string | null;
};

/** The signed-in person's token, refreshed if it has run out. Search works signed out too. */
async function currentToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function postSearch(input: SearchInput, deps: Deps = {}): Promise<SearchResult> {
  const fetchFn = deps.fetchFn ?? wholeFetch;
  const env = deps.url && deps.publishableKey ? null : getEnv();
  const url = deps.url ?? env!.EXPO_PUBLIC_SUPABASE_URL;
  const key = deps.publishableKey ?? env!.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  const headers: Record<string, string> = { 'content-type': 'application/json', apikey: key };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const token = deps.accessToken !== undefined ? deps.accessToken : await currentToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetchFn(`${url.replace(/\/$/, '')}/functions/v1/search`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: input.text, filters: input.filters, offset: input.offset ?? 0 }),
      signal: controller.signal,
    });
  } catch {
    // No answer in time means the server is slow; anything else means no connection.
    throw new SearchError(controller.signal.aborted ? 'unavailable' : 'offline');
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) throw new SearchError('rate_limited');
  if (response.status === 400 || response.status === 401 || response.status === 413) {
    throw new SearchError('invalid_request');
  }
  if (!response.ok) throw new SearchError('unavailable');

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SearchError('unavailable');
  }
  const parsed = Result.safeParse(body);
  if (!parsed.success) throw new SearchError('unavailable');
  return parsed.data;
}
