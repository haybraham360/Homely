// The search Edge Function: real connections for handler.ts.
// Secrets are read here and never leave the server. verify_jwt is off for this
// function (supabase/config.jsonc); handler.ts checks the publishable key itself.
import { createClient } from '@supabase/supabase-js';
import type { ResolvedFilters } from '../_shared/search-contract.ts';
import { InvalidSearchError, createHandler, type ListingRow } from './handler.ts';
import { clientParse } from './parser.ts';
import { buildRefs, type CalendarEvent, type Place, type Refs, type Tag } from './refs.ts';

/** Supabase gives named keys as JSON ({"default": "sb_..."}); the local CLI may give one key. */
function keys(jsonName: string, singleName: string, legacyName: string): string[] {
  const json = Deno.env.get(jsonName);
  if (json) {
    try {
      const values = Object.values(JSON.parse(json) as Record<string, unknown>);
      const found = values.filter((v): v is string => typeof v === 'string' && v.length > 0);
      if (found.length) return found;
    } catch {
      // fall through to the single-key names
    }
  }
  return [Deno.env.get(singleName), Deno.env.get(legacyName)].filter((v): v is string => !!v);
}

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
const publishableKeys = keys('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY');
if (!url || !secretKey || publishableKeys.length === 0) {
  throw new Error('search: Supabase URL and keys are missing');
}

const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY') || null;
const dailyLimit = Number.parseInt(Deno.env.get('SEARCH_DAILY_LIMIT') ?? '', 10);
const ipSalt = Deno.env.get('IP_HASH_SALT') ?? '';
// Proxies in front of the function that add to x-forwarded-for. Check on the hosted project.
const proxyHops = Number.parseInt(Deno.env.get('TRUSTED_PROXY_HOPS') ?? '1', 10) || 1;

// Bypasses row level security. Used only for the calls below, never with guest input as SQL.
const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const REFS_TTL_MS = 10 * 60 * 1000;
let refsCache: { at: number; refs: Refs } | null = null;

async function loadRefs(): Promise<Refs> {
  if (refsCache && Date.now() - refsCache.at < REFS_TTL_MS) return refsCache.refs;
  const [places, tags, events] = await Promise.all([
    admin.from('places').select('slug, name, kind, parent_slug, aliases').order('slug'),
    admin.from('tags').select('slug, label, kind, synonyms').order('slug'),
    admin.from('calendar_events').select('slug, year, name, aliases, starts_on, ends_on, is_tentative'),
  ]);
  if (places.error || tags.error || events.error) throw new Error('search: could not load places and tags');
  const refs = buildRefs(places.data as Place[], tags.data as Tag[], events.data as CalendarEvent[]);
  refsCache = { at: Date.now(), refs };
  return refs;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(
  createHandler({
    publishableKeys,
    claude: anthropicKey ? clientParse(anthropicKey) : null,
    // Unset or unreadable means no Claude calls at all: fail closed on cost.
    dailyClaudeLimit: Number.isFinite(dailyLimit) && dailyLimit > 0 ? dailyLimit : 0,
    proxyHops,
    now: () => Date.now(),

    async userIdFrom(authorization) {
      const token = authorization.replace(/^Bearer\s+/i, '');
      // Only a person's session token (a JWT) is looked at; API keys are not sessions.
      if (token.split('.').length !== 3) return null;
      const { data, error } = await admin.auth.getClaims(token);
      if (error || !data) return null;
      const claims = data.claims as { sub?: string; role?: string };
      return claims.role === 'authenticated' && claims.sub ? claims.sub : null;
    },

    async hashIp(ip) {
      if (!ipSalt) throw new Error('search: IP_HASH_SALT is not set');
      return (await sha256(`${ipSalt}:${ip}`)).slice(0, 32);
    },

    async hitRateLimit(bucket, windowSeconds, max) {
      const { data, error } = await admin.rpc('hit_rate_limit', {
        p_bucket: bucket,
        p_window_seconds: windowSeconds,
        p_max: max,
      });
      if (error) throw new Error('search: rate limit check failed');
      return data === true;
    },

    loadRefs,

    async searchListings(filters: ResolvedFilters, limit: number, offset: number) {
      const { data, error } = await admin.rpc('search_listings', { p: filters, p_limit: limit, p_offset: offset });
      if (error) {
        if (error.message?.includes('invalid_search')) throw new InvalidSearchError();
        throw new Error('search: search_listings failed');
      }
      return (data ?? []) as ListingRow[];
    },

    async logSearch(row) {
      const { error } = await admin.from('search_logs').insert(row);
      if (error) throw new Error('search: log insert failed');
    },
  }),
);
