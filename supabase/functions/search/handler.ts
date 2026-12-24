// POST /functions/v1/search (docs/03-search.md, docs/05-api.md).
// Limit, parse, resolve, query, loosen, answer. Everything outside this file
// (database, Claude, clock) comes in through SearchDeps, so it can be tested.
import {
  ResolvedFilters,
  SearchRequest,
  type ParsedSearch,
} from '../_shared/search-contract.ts';
import { todayInLagos } from '../_shared/dates.ts';
import { fallbackParse, unreadDates } from './fallback.ts';
import { loosenSteps } from './loosen.ts';
import { parseWithClaude, type ParseFn } from './parser.ts';
import { redact, redactDeep } from './redact.ts';
import type { Refs } from './refs.ts';
import { checkFilters, resolveParsed, type Outcome } from './resolve.ts';
import { buildSentence } from './sentence.ts';

export class InvalidSearchError extends Error {
  constructor() {
    super('invalid_search');
    this.name = 'InvalidSearchError';
  }
}

export type ListingRow = Record<string, unknown> & { total_count?: number | string };

export interface SearchDeps {
  /** Every publishable key the project has. Sent by the app in the apikey header. */
  publishableKeys: string[];
  /** Null when there is no Claude key: every search uses the simple parser. */
  claude: ParseFn | null;
  /** Claude calls a day, across everyone. 0 turns Claude off. Signed-out searches may use half. */
  dailyClaudeLimit: number;
  /**
   * How many proxies in front of the function add an address to x-forwarded-for.
   * The caller's address is that many entries from the right: entries further left
   * are whatever the caller sent. Default 1. Check on the hosted project (PROGRESS.md).
   */
  proxyHops?: number;
  now: () => number;
  /** The signed-in person's id from a verified session token, or null. */
  userIdFrom: (authorization: string) => Promise<string | null>;
  hashIp: (ip: string) => Promise<string>;
  /** True while the caller is within the limit. */
  hitRateLimit: (bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
  loadRefs: () => Promise<Refs>;
  /** Throws InvalidSearchError when the database refuses the filters. */
  searchListings: (filters: ResolvedFilters, limit: number, offset: number) => Promise<ListingRow[]>;
  logSearch: (row: {
    query: string;
    parsed: ParsedSearch;
    result_count: number;
    used_fallback: boolean;
    latency_ms: number;
  }) => Promise<void>;
}

const MAX_TEXT = 300;
/** A full request with every filter is under 2 KB. */
const MAX_BODY_BYTES = 16 * 1024;
const PAGE_SIZE = 20;
const CLAUDE_TIME_MS = 5000;
const HOUR = 3600;
const DAY = 86400;
const LIMITS = {
  signedOut: 20,
  signedIn: 60,
  // Edits and paging are cheap, but still capped so nobody can hammer the database.
  filtersOnly: 600,
};

function error(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** The address our own proxy added: counted from the right, never the caller's own first entry. */
function callerIp(req: Request, hops: number): string {
  const entries = (req.headers.get('x-forwarded-for') ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  return entries[entries.length - Math.max(1, hops)] ?? entries[0] ?? 'unknown';
}

function totalOf(rows: ListingRow[]): number {
  const n = Number(rows[0]?.total_count ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function withoutCount(rows: ListingRow[]): Record<string, unknown>[] {
  return rows.map(({ total_count: _count, ...row }) => row);
}

/**
 * The daily Claude limit. Windows follow UTC days, so it resets at 01:00 in Lagos.
 * Signed-out searches share at most half, so a flood of them (even from faked
 * addresses) can't use Claude up for signed-in guests.
 */
async function claudeAllowed(deps: SearchDeps, signedIn: boolean): Promise<boolean> {
  const limit = deps.dailyClaudeLimit;
  if (limit <= 0) return false;
  if (!signedIn && !(await deps.hitRateLimit('search:claude:signed-out', DAY, Math.ceil(limit / 2)))) {
    return false;
  }
  return await deps.hitRateLimit('search:claude', DAY, limit);
}

export function createHandler(deps: SearchDeps) {
  return async function handle(req: Request): Promise<Response> {
    const started = deps.now();
    if (req.method !== 'POST') return error(405, 'invalid_request', 'Use POST.');

    // The app's publishable key, in apikey. verify_jwt is off for this function.
    const apikey = req.headers.get('apikey') ?? '';
    if (!apikey || !deps.publishableKeys.includes(apikey)) {
      return error(401, 'invalid_request', 'Missing or unknown API key.');
    }

    const declared = Number(req.headers.get('content-length') ?? 0);
    if (declared > MAX_BODY_BYTES) return error(413, 'invalid_request', 'The request is too large.');
    let body: unknown;
    try {
      const raw = await req.text();
      if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
        return error(413, 'invalid_request', 'The request is too large.');
      }
      body = JSON.parse(raw);
    } catch {
      return error(400, 'invalid_request', 'The request is not JSON.');
    }
    // Trim to 300 characters before checking, as docs/03 says, rather than refusing.
    // Blank text is no text, and the next page never reads text: it only repeats the filters.
    if (body && typeof body === 'object' && typeof (body as { text?: unknown }).text === 'string') {
      const b = body as { text: string | null; offset?: unknown };
      b.text = (body as { text: string }).text.trim().slice(0, MAX_TEXT) || null;
      if (typeof b.offset === 'number' && b.offset > 0) b.text = null;
    }
    const request = SearchRequest.safeParse(body);
    if (!request.success) return error(400, 'invalid_request', 'The search request is not valid.');
    const { text, offset } = request.data;

    try {
      // 1. Limit. The id comes from a verified session only, never from the body.
      const auth = req.headers.get('authorization') ?? '';
      const userId = auth ? await deps.userIdFrom(auth) : null;
      const who = userId ? `user:${userId}` : `ip:${await deps.hashIp(callerIp(req, deps.proxyHops ?? 1))}`;
      const mayParse = text !== null &&
        await deps.hitRateLimit(`search:${who}`, HOUR, userId ? LIMITS.signedIn : LIMITS.signedOut);
      // Phones on one mobile network can share an address, so signed out, typed searches past the
      // limit get the simple parser. They cost the same as changing a filter, and count as one.
      const allowed = mayParse ||
        ((text === null || !userId) && await deps.hitRateLimit(`search-filters:${who}`, HOUR, LIMITS.filtersOnly));
      if (!allowed) return error(429, 'rate_limited', 'Too many searches. Try again later.');

      const refs = await deps.loadRefs();
      const today = todayInLagos(deps.now());
      const notes: string[] = [];

      let current: ResolvedFilters | null = null;
      if (request.data.filters) {
        const checked = checkFilters(request.data.filters, { refs, today });
        current = checked.filters;
        notes.push(...checked.notes);
      }

      // 2 and 3. Parse and resolve, only when there is new text.
      let outcome: Outcome | 'nothing_found' = 'results';
      let filters: ResolvedFilters;
      let parsed: ParsedSearch | null = null;
      let usedFallback = false;
      if (text) {
        if (mayParse && deps.claude && await claudeAllowed(deps, userId !== null)) {
          const result = await parseWithClaude(
            deps.claude,
            // Claude never sees phone numbers or email addresses.
            { text: redact(text), refs, today, current },
            {
              now: deps.now,
              deadline: deps.now() + CLAUDE_TIME_MS,
              // A fixed word only, so a wrong key can be told apart from a slow evening.
              failed: (reason) => console.error(JSON.stringify({ event: 'search_parse_failed', reason })),
            },
          );
          parsed = result?.parsed ?? null;
          if (result) {
            const u = result.usage;
            // Token counts only: never the text.
            console.log(JSON.stringify({
              event: 'search_parse',
              input_tokens: u.input_tokens,
              cache_read_tokens: u.cache_read_input_tokens ?? 0,
              cache_write_tokens: u.cache_creation_input_tokens ?? 0,
              output_tokens: u.output_tokens,
            }));
          }
        }
        if (parsed === null) {
          usedFallback = true;
          parsed = fallbackParse(text, { refs, today, current });
          const unread = unreadDates(text);
          if (unread) notes.push(unread);
        }
        const resolved = resolveParsed(parsed, { refs, today, current });
        outcome = resolved.outcome;
        filters = ResolvedFilters.parse(resolved.filters);
        notes.push(...resolved.notes);
      } else {
        filters = current!;
      }

      // 4 and 5. Query, then loosen if nothing was found on the first page.
      let rows: ListingRow[] = [];
      const loosened: string[] = [];
      if (outcome === 'results') {
        rows = await deps.searchListings(filters, PAGE_SIZE, offset);
        if (rows.length === 0 && offset === 0) {
          const changes: string[] = [];
          for (const step of loosenSteps(filters, refs)) {
            changes.push(step.change);
            const found = await deps.searchListings(step.filters, PAGE_SIZE, 0);
            if (found.length > 0) {
              rows = found;
              filters = step.filters;
              loosened.push(...changes);
              break;
            }
          }
        }
        // Past the last page is not "nothing found": the first page had stays.
        if (rows.length === 0 && offset === 0) outcome = 'nothing_found';
      }
      const total = totalOf(rows);

      if (text && parsed) {
        try {
          await deps.logSearch({
            query: redact(text),
            parsed: redactDeep(parsed),
            result_count: total,
            used_fallback: usedFallback,
            latency_ms: Math.round(deps.now() - started),
          });
        } catch (e) {
          // A lost log line must not lose the search. Never print the text.
          console.error(JSON.stringify({ event: 'search_log_failed', error: (e as Error)?.name }));
        }
      }

      // 6. Answer
      return Response.json({
        outcome,
        filters,
        sentence: buildSentence(filters, refs, today),
        notes,
        loosened,
        used_fallback: usedFallback,
        total,
        listings: withoutCount(rows),
      });
    } catch (e) {
      if (e instanceof InvalidSearchError) {
        return error(400, 'invalid_request', 'The search request is not valid.');
      }
      console.error(JSON.stringify({ event: 'search_failed', error: (e as Error)?.name }));
      return error(500, 'search_unavailable', 'Search is not available right now.');
    }
  };
}
