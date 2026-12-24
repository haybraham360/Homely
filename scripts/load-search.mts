// `npm run test:load`: many people searching at once on this computer, with a stand-in for Claude
// that answers as slowly as asked, so it costs nothing (docs/11: never call real Claude here).
// Real: our search function, the local database. Not here: the functions server and its gateway
// (the search function is run alone), limits for each person, the phone's network, and how the online
// server starts and limits its workers, which needs the hosted project (PROGRESS.md).
// Reports how long searches take in all, and how much of that is ours rather than Claude's.
// Options: --people 20 --seconds 20
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

import { localKeys, sql, startSearchAlone } from './local-stack.mts';

const { values } = parseArgs({
  options: {
    people: { type: 'string', default: '20' },
    seconds: { type: 'string', default: '20' },
  },
});
const people = Number(values.people);
const seconds = Number(values.seconds);

const NOTHING = {
  intent: 'search',
  places: [],
  excluded_places: [],
  near: null,
  check_in: null,
  check_out: null,
  window_from: null,
  window_to: null,
  nights: null,
  guests: null,
  bedrooms_min: null,
  beds_min: null,
  bathrooms_min: null,
  property_types: [],
  amenities: [],
  vibes: [],
  budget_min_naira: null,
  budget_max_naira: null,
  budget_basis: null,
  pets: false,
  events: false,
  smoking: false,
  sort: 'relevance',
  keywords: null,
  cannot_filter: [],
};
const SEARCHES = [
  [
    'two rooms in lekki under 150k',
    { places: ['lekki'], bedrooms_min: 2, budget_max_naira: 150_000, budget_basis: 'per_night' },
  ],
  ['somewhere with a pool in abuja', { places: ['abuja'], amenities: ['pool'] }],
  ['quiet place for four in ikoyi', { places: ['ikoyi'], guests: 4, vibes: ['quiet'] }],
  // Nothing matches, so the server also tries every looser search: its slowest work.
  [
    'ten bedroom villa in ikeja under 10k',
    { places: ['ikeja'], bedrooms_min: 10, budget_max_naira: 10_000, budget_basis: 'per_night' },
  ],
] as const;

// A guess until the paid test runs: most answers near a second, a long tail that sometimes passes
// our 5 second limit, one in 50 refused.
let asked = 0;
function claudeDelay(): number {
  return Math.min(8000, 500 - 500 * Math.log(1 - Math.random()));
}
const delays = new Map<string, number>();
const claude = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    asked++;
    const id = /load-(\d+)/.exec(body)?.[1] ?? '';
    const found = SEARCHES.find(([text]) => body.includes(text));
    const ms = claudeDelay();
    delays.set(id, (delays.get(id) ?? 0) + ms);
    setTimeout(() => {
      if (Math.random() < 0.02) {
        res.writeHead(529, { 'content-type': 'application/json' });
        return res.end('{"type":"error","error":{"type":"overloaded_error","message":"busy"}}');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: 'stand-in',
          stop_sequence: null,
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ ...NOTHING, ...found?.[1] }) }],
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      );
    }, ms);
  });
});
await new Promise<void>((ready) => claude.listen(0, '127.0.0.1', ready));
const port = (claude.address() as { port: number }).port;

const key = localKeys().publishable;
const { url, stop } = await startSearchAlone({
  ANTHROPIC_API_KEY: 'not-a-real-key',
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
  SEARCH_DAILY_LIMIT: '1000000',
  IP_HASH_SALT: 'load-only',
});
const since = sql('select now()');
const times: number[] = [];
const ours: number[] = [];
let wrong = 0;
let simple = 0;
let n = 0;
async function search(record: boolean) {
  const id = String(++n);
  const [text] = SEARCHES[n % SEARCHES.length]!;
  const started = performance.now();
  const answer = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: key,
      'content-type': 'application/json',
      'x-forwarded-for': `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`,
    },
    body: JSON.stringify({ text: `${text} load-${id}`, filters: null, offset: 0 }),
  }).catch(() => null);
  const body = answer?.ok ? ((await answer.json()) as { used_fallback: boolean }) : null;
  const took = performance.now() - started;
  if (!record) return;
  if (!body) wrong++;
  else if (body.used_fallback) simple++;
  times.push(took);
  if (body && !body.used_fallback) ours.push(took - (delays.get(id) ?? 0));
}
const at = (list: number[], share: number) =>
  Math.round(
    [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))] ??
      0,
  );
try {
  // The first ones start the function and load the places: not what a busy evening is like.
  await Promise.all(Array.from({ length: people }, () => search(false)));
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: people }, async () => {
      while (Date.now() < end) await search(true);
    }),
  );
  console.log(`${people} people searching without a pause for ${seconds} seconds`);
  console.log(
    `  ${times.length} searches, ${(times.length / seconds).toFixed(1)} a second, ${wrong} failed, ${simple} read by the simple parser, ${asked} calls to the stand-in`,
  );
  console.log(
    `  In all:   middle ${at(times, 0.5)} ms, slowest 5% over ${at(times, 0.95)} ms (targets: 2500 and 6000, with a phone's network on top)`,
  );
  console.log(`  Our part: middle ${at(ours, 0.5)} ms, slowest 5% over ${at(ours, 0.95)} ms`);
} finally {
  stop();
  claude.close();
  sql(`delete from search_logs where created_at >= '${since}' and query like '%load-%';
       delete from rate_limits where window_start >= '${since}'::timestamptz - interval '1 day' and bucket like 'search:%';`);
}
// Nearly all must have gone through the stand-in, or this measured only the simple parser.
const skipped = asked === 0 || simple > times.length * 0.05;
if (skipped) console.log('  Too few searches reached the stand-in for Claude.');
process.exit(skipped || wrong > 0 || at(times, 0.5) > 2500 || at(times, 0.95) > 6000 ? 1 : 0);
