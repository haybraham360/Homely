import { SearchResponse, type ResolvedFilters } from '../_shared/search-contract.ts';
import { assert, assertEquals } from './assert.ts';
import { InvalidSearchError, createHandler, type SearchDeps } from './handler.ts';
import type { ParseFn } from './parser.ts';
import { EMPTY_FILTERS } from './resolve.ts';
import { parsed, refs } from './test-data.ts';

const KEY = 'sb_publishable_test';
// 10:00 on Tuesday 22 December 2026 in Lagos.
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);

interface Fake {
  deps: SearchDeps;
  buckets: { bucket: string; window: number; max: number }[];
  searches: { filters: ResolvedFilters; offset: number }[];
  logs: Record<string, unknown>[];
  claudeCalls: number;
}

function fake(over: Partial<SearchDeps> = {}, opts: { found?: (f: ResolvedFilters) => number; limitHit?: string } = {}): Fake {
  const f: Fake = { buckets: [], searches: [], logs: [], claudeCalls: 0, deps: null as unknown as SearchDeps };
  const found = opts.found ?? (() => 2);
  f.deps = {
    publishableKeys: [KEY],
    claude: null,
    dailyClaudeLimit: 1000,
    now: () => NOW,
    userIdFrom: (auth) => Promise.resolve(auth === 'Bearer user-token' ? 'user-1' : null),
    hashIp: (ip) => Promise.resolve(`hash(${ip})`),
    hitRateLimit: (bucket, window, max) => {
      f.buckets.push({ bucket, window, max });
      return Promise.resolve(!(opts.limitHit && bucket.startsWith(opts.limitHit)));
    },
    loadRefs: () => Promise.resolve(refs),
    searchListings: (filters, _limit, offset) => {
      f.searches.push({ filters, offset });
      const n = found(filters);
      return Promise.resolve(
        Array.from({ length: n }, (_, i) => ({ id: `stay-${i}`, title: `Stay ${i}`, total_count: n })),
      );
    },
    logSearch: (row) => {
      f.logs.push(row);
      return Promise.resolve();
    },
    ...over,
  };
  return f;
}

function claudeReturns(p: ReturnType<typeof parsed>, f: Fake): ParseFn {
  return () => {
    f.claudeCalls += 1;
    return Promise.resolve({
      stop_reason: 'end_turn',
      parsed_output: p,
      usage: { input_tokens: 3000, output_tokens: 200, cache_read_input_tokens: 2800, cache_creation_input_tokens: 0 },
    });
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/functions/v1/search', {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7, 10.0.0.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function json(res: Response) {
  return await res.json();
}

Deno.test('only POST with our publishable key in apikey', async () => {
  const h = createHandler(fake().deps);
  const get = await h(new Request('http://localhost/', { method: 'GET', headers: { apikey: KEY } }));
  assertEquals(get.status, 405);
  for (const headers of [{ apikey: '' }, { apikey: 'sb_secret_nope' }]) {
    const res = await h(post({ text: 'yaba', filters: null }, headers));
    assertEquals(res.status, 401);
    assertEquals((await json(res)).error.code, 'invalid_request');
  }
});

Deno.test('bad bodies are invalid_request', async () => {
  const h = createHandler(fake().deps);
  for (const body of ['not json', { text: null, filters: null }, { text: '   ', filters: null }, { text: 'x', filters: { place_slugs: 'yaba' } }, { text: 'x', filters: null, offset: -1 }]) {
    const res = await h(post(body));
    assertEquals(res.status, 400, JSON.stringify(body));
    const out = await json(res);
    assertEquals(Object.keys(out), ['error']);
    assertEquals(out.error.code, 'invalid_request');
  }
});

Deno.test('map areas that make no sense are invalid_request', async () => {
  const h = createHandler(fake().deps);
  const bad = [
    { north: 6.4, south: 6.6, east: 3.6, west: 3.2 },
    { north: 95, south: 6.4, east: 3.6, west: 3.2 },
    { north: 6.6, south: 6.4, east: 200, west: 3.2 },
    { north: 6.6, south: 6.4, east: 3.2, west: 3.6 },
  ];
  for (const bounds of bad) {
    const res = await h(post({ text: null, filters: { ...EMPTY_FILTERS, bounds } }));
    assertEquals(res.status, 400, JSON.stringify(bounds));
  }
  const ok = await h(post({ text: null, filters: { ...EMPTY_FILTERS, bounds: { north: 6.6, south: 6.4, east: 3.6, west: 3.2 } } }));
  assertEquals(ok.status, 200);
});

Deno.test('the Phase 3 check: with no Claude key, "2 bedroom Lekki under 150k" still works', async () => {
  const f = fake();
  const res = await createHandler(f.deps)(post({ text: '2 bedroom Lekki under 150k', filters: null }));
  assertEquals(res.status, 200);
  const out = await json(res);
  assert(SearchResponse.safeParse(out).success, 'matches the contract');
  assertEquals([out.outcome, out.used_fallback, out.total], ['results', true, 2]);
  assertEquals(
    [out.filters.place_slugs, out.filters.bedrooms_min, out.filters.nightly_max_kobo],
    [['lekki'], 2, 15_000_000],
  );
  assertEquals(out.sentence.map((p: { text: string }) => p.text).join(''), '2-bedroom in Lekki, under ₦150,000 a night');
  assertEquals(out.listings[0], { id: 'stay-0', title: 'Stay 0' });
});

Deno.test('text over 300 characters is trimmed, not refused', async () => {
  const f = fake();
  const res = await createHandler(f.deps)(post({ text: `yaba ${'a'.repeat(400)}`, filters: null }));
  assertEquals(res.status, 200);
  assertEquals((f.logs[0]!.query as string).length, 300);
});

Deno.test('signed out: past 20 typed searches an hour from one address, the simple parser answers', async () => {
  const f = fake({}, { limitHit: 'search:ip:' });
  f.deps.claude = claudeReturns(parsed({ places: ['ikoyi'] }), f);
  const res = await createHandler(f.deps)(post({ text: 'yaba', filters: null }));
  assertEquals(res.status, 200);
  const out = await json(res);
  assertEquals([f.claudeCalls, out.used_fallback, out.filters.place_slugs], [0, true, ['yaba']]);
  // Then it counts with filter changes, and leaves the daily Claude limit alone.
  assertEquals(f.buckets, [
    { bucket: 'search:ip:hash(10.0.0.1)', window: 3600, max: 20 },
    { bucket: 'search-filters:ip:hash(10.0.0.1)', window: 3600, max: 600 },
  ]);
});

Deno.test('signed out: past the higher limit too, the search is refused', async () => {
  const f = fake({ hitRateLimit: () => Promise.resolve(false) });
  const res = await createHandler(f.deps)(post({ text: 'yaba', filters: null }));
  assertEquals(res.status, 429);
  assertEquals((await json(res)).error.code, 'rate_limited');
  assertEquals(f.searches.length, 0);
});

Deno.test('signed in: past 60 typed searches an hour, the search is refused', async () => {
  const f = fake({}, { limitHit: 'search:user:' });
  const res = await createHandler(f.deps)(post({ text: 'yaba', filters: null }, { authorization: 'Bearer user-token' }));
  assertEquals(res.status, 429);
  assertEquals(f.searches.length, 0);
});

Deno.test('signed in: 60 an hour per person, from the session only', async () => {
  const f = fake();
  await createHandler(f.deps)(post({ text: 'yaba', filters: null }, { authorization: 'Bearer user-token' }));
  assertEquals(f.buckets[0], { bucket: 'search:user:user-1', window: 3600, max: 60 });
  // A token that does not check out counts as signed out.
  const g = fake();
  await createHandler(g.deps)(post({ text: 'yaba', filters: null }, { authorization: 'Bearer forged' }));
  assertEquals(g.buckets[0]!.bucket, 'search:ip:hash(10.0.0.1)');
});

Deno.test('Claude reads the text when the key is set, within the daily limit', async () => {
  const f = fake();
  f.deps.claude = claudeReturns(parsed({ places: ['ikoyi'], guests: 2 }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'ikoyi for two', filters: null })));
  assertEquals([f.claudeCalls, out.used_fallback, out.filters.place_slugs, out.filters.guests], [1, false, ['ikoyi'], 2]);
  assert(f.buckets.some((b) => b.bucket === 'search:claude' && b.window === 86400 && b.max === 1000));
  // Signed-out searches share at most half the daily Claude limit.
  assert(f.buckets.some((b) => b.bucket === 'search:claude:signed-out' && b.window === 86400 && b.max === 500));
});

Deno.test('past the daily limit, the simple parser is used', async () => {
  const f = fake({}, { limitHit: 'search:claude' });
  f.deps.claude = claudeReturns(parsed({ places: ['ikoyi'] }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'yaba', filters: null })));
  assertEquals([f.claudeCalls, out.used_fallback, out.filters.place_slugs], [0, true, ['yaba']]);
});

Deno.test('a daily limit of 0 never calls Claude', async () => {
  const f = fake({ dailyClaudeLimit: 0 });
  f.deps.claude = claudeReturns(parsed({ places: ['ikoyi'] }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'yaba', filters: null })));
  assertEquals([f.claudeCalls, out.used_fallback], [0, true]);
});

Deno.test('not a search: nothing is searched', async () => {
  const f = fake();
  f.deps.claude = claudeReturns(parsed({ intent: 'not_a_search' }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'write me a poem', filters: null })));
  assertEquals([out.outcome, out.total, out.listings, f.searches.length], ['not_a_search', 0, [], 0]);
});

Deno.test('a place we do not cover: nothing is searched, and the place is named', async () => {
  const f = fake();
  f.deps.claude = claudeReturns(parsed({ places: ['Owerri'], bedrooms_min: 2 }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'Owerri 2 bedroom', filters: null })));
  assertEquals([out.outcome, f.searches.length], ['place_not_covered', 0]);
  assertEquals(out.notes, ["We don't have stays in Owerri yet. Try one of these cities."]);
});

Deno.test('nothing found: loosen until something is, and say what changed', async () => {
  // Stays exist only once the price limit is raised.
  const f = fake({}, { found: (x) => (x.nightly_max_kobo !== null && x.nightly_max_kobo > 15_000_000 ? 3 : 0) });
  f.deps.claude = claudeReturns(
    parsed({ places: ['lekki-phase-1'], bedrooms_min: 2, budget_max_naira: 150000, amenities: ['pool', 'power_24_7'] }),
    f,
  );
  const out = await json(await createHandler(f.deps)(post({ text: 'x', filters: null })));
  assertEquals(out.outcome, 'results');
  assertEquals(out.loosened, ['Left out a swimming pool', 'Raised the price limit to ₦180,000']);
  assertEquals([out.filters.nightly_max_kobo, out.filters.amenities, out.total], [18_000_000, ['power_24_7'], 3]);
  assertEquals(f.searches.length, 3);
});

Deno.test('nothing found at all: the guest search comes back unchanged', async () => {
  const f = fake({}, { found: () => 0 });
  f.deps.claude = claudeReturns(parsed({ places: ['lekki-phase-1'], bedrooms_min: 2 }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'x', filters: null })));
  assertEquals([out.outcome, out.loosened, out.filters.place_slugs, out.filters.bedrooms_min], ['nothing_found', [], ['lekki-phase-1'], 2]);
});

Deno.test('edits and paging never call Claude, and the next page is not loosened', async () => {
  const f = fake({}, { found: () => 0 });
  f.deps.claude = claudeReturns(parsed(), f);
  const filters = { ...EMPTY_FILTERS, place_slugs: ['yaba'], bedrooms_min: 3 };
  const out = await json(await createHandler(f.deps)(post({ text: null, filters, offset: 20 })));
  assertEquals([f.claudeCalls, f.searches.length, f.searches[0]!.offset, out.outcome], [0, 1, 20, 'results']);
  assertEquals(f.buckets.map((b) => b.bucket), ['search-filters:ip:hash(10.0.0.1)']);
  assertEquals(f.logs.length, 0);
});

Deno.test('a follow-up passes the current filters to Claude', async () => {
  const f = fake();
  let currentSeen = '';
  f.deps.claude = (params) => {
    currentSeen = JSON.stringify(params.system);
    return claudeReturns(parsed({ places: ['yaba'], bedrooms_min: 3 }), f)(params, { timeout: 1 });
  };
  const filters = { ...EMPTY_FILTERS, place_slugs: ['yaba'], bedrooms_min: 2 };
  await createHandler(f.deps)(post({ text: 'make it 3 bedrooms', filters }));
  assert(currentSeen.includes('{\\"places\\":[\\"yaba\\"],\\"bedrooms_min\\":2}'), currentSeen.slice(-200));
});

Deno.test('the log has no account, and no email or phone number', async () => {
  const f = fake();
  await createHandler(f.deps)(
    post({ text: 'yaba call 08031234567 or me@mail.com', filters: null }, { authorization: 'Bearer user-token' }),
  );
  const log = f.logs[0]!;
  assertEquals(Object.keys(log).sort(), ['latency_ms', 'parsed', 'query', 'result_count', 'used_fallback']);
  assertEquals(log.query, 'yaba call [phone] or [email]');
  assert(!JSON.stringify(log).includes('user-1'));
});

Deno.test('a search the database refuses is invalid_request; other failures say nothing inside', async () => {
  const bad = fake({ searchListings: () => Promise.reject(new InvalidSearchError()) });
  const res = await createHandler(bad.deps)(post({ text: 'yaba', filters: null }));
  assertEquals([res.status, (await json(res)).error.code], [400, 'invalid_request']);

  const down = fake({ searchListings: () => Promise.reject(new Error('connection to 10.0.0.5 refused for yaba')) });
  const res2 = await createHandler(down.deps)(post({ text: 'yaba', filters: null }));
  const body = await json(res2);
  assertEquals([res2.status, body.error.code], [500, 'search_unavailable']);
  assert(!JSON.stringify(body).includes('10.0.0.5'));
});

Deno.test('a faked first address does not get a new allowance: the address our gateway added is used', async () => {
  const f = fake();
  const h = createHandler(f.deps);
  for (const fakeFirst of ['1.2.3.4', '5.6.7.8']) {
    await h(post({ text: 'yaba', filters: null }, { 'x-forwarded-for': `${fakeFirst}, 198.51.100.4` }));
  }
  assertEquals(f.buckets.filter((b) => b.bucket.startsWith('search:ip:')).map((b) => b.bucket), [
    'search:ip:hash(198.51.100.4)',
    'search:ip:hash(198.51.100.4)',
  ]);
});

Deno.test('signed-in searches are not held back by the signed-out share of Claude', async () => {
  const f = fake({}, { limitHit: 'search:claude:signed-out' });
  f.deps.claude = claudeReturns(parsed({ places: ['ikoyi'] }), f);
  const out = await json(await createHandler(f.deps)(post({ text: 'ikoyi', filters: null }, { authorization: 'Bearer user-token' })));
  assertEquals([f.claudeCalls, out.used_fallback], [1, false]);
  const g = fake({}, { limitHit: 'search:claude:signed-out' });
  g.deps.claude = claudeReturns(parsed({ places: ['ikoyi'] }), g);
  const anon = await json(await createHandler(g.deps)(post({ text: 'yaba', filters: null })));
  assertEquals([g.claudeCalls, anon.used_fallback], [0, true]);
});

Deno.test('oversized requests are refused before any work', async () => {
  const f = fake();
  const h = createHandler(f.deps);
  const many = Array.from({ length: 21 }, () => 'wifi');
  const filters = { ...EMPTY_FILTERS, amenities: many };
  for (const body of [{ text: null, filters }, { text: 'yaba', filters: null, offset: 1001 }]) {
    const res = await h(post(body));
    assertEquals(res.status, 400, JSON.stringify(body).slice(0, 60));
  }
  const huge = await h(post({ text: 'yaba', filters: null, padding: 'x'.repeat(20_000) }));
  assertEquals(huge.status, 413);
  assertEquals((await json(huge)).error.code, 'invalid_request');
  assertEquals(f.buckets.length, 0);
});

Deno.test('review: the text sent to Claude has phone numbers and emails blanked', async () => {
  const f = fake();
  let sent = '';
  f.deps.claude = (params) => {
    sent = JSON.stringify(params.messages);
    return claudeReturns(parsed({ places: ['yaba'] }), f)(params, { timeout: 1 });
  };
  await createHandler(f.deps)(post({ text: 'yaba, call 08031234567 or a@b.co', filters: null }));
  assert(sent.includes('[phone]') && sent.includes('[email]') && !sent.includes('0803'), sent);
});

Deno.test('review: paging never reads text, and blank text with filters is no text', async () => {
  const f = fake();
  f.deps.claude = claudeReturns(parsed({ places: ['ikoyi'] }), f);
  const filters = { ...EMPTY_FILTERS, place_slugs: ['yaba'] };
  const paged = await json(await createHandler(f.deps)(post({ text: 'ikoyi', filters, offset: 20 })));
  assertEquals([f.claudeCalls, paged.filters.place_slugs], [0, ['yaba']]);
  const blank = await createHandler(f.deps)(post({ text: '   ', filters }));
  assertEquals([blank.status, f.claudeCalls], [200, 0]);
});
