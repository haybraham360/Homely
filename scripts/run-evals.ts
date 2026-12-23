// npm run evals: every case in evals/search-cases.jsonl against the real model.
// Costs money (about 2 US cents a run). Ask the owner before running it.
// Needs ANTHROPIC_API_KEY, read from supabase/functions/.env by the npm script.
//
// Compares only the fields under "expect". Lists are compared without order.
// cannot_filter passes if the main words match. Pass marks are from docs/03-search.md.
import type { ParsedSearch } from '../supabase/functions/_shared/search-contract.ts';
import { MODEL, clientParse, parseWithClaude, type ParseResult } from '../supabase/functions/search/parser.ts';
import { buildRefs } from '../supabase/functions/search/refs.ts';

interface Case {
  id: string;
  today: string;
  text: string;
  current: Partial<ParsedSearch> | null;
  expect: Partial<ParsedSearch>;
}

// Haiku 5.5 prices per million tokens, prompts under 100K. Check
// https://platform.claude.com/docs/en/about-claude/models/overview before trusting a total.
const PRICE = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };
/** Production gives Claude 5 seconds; evals allow longer so slowness is reported, not scored. */
const EVAL_TIME_MS = 15_000;
const PRODUCTION_TIME_MS = 5_000;

const CORE = new Set([
  'places', 'excluded_places', 'near',
  'check_in', 'check_out', 'window_from', 'window_to', 'nights',
  'guests',
  'budget_min_naira', 'budget_max_naira', 'budget_basis',
]);
const STOP = new Set(['a', 'an', 'the', 'to', 'for', 'of', 'in', 'and', 'or', 'with', 'my', 'near', 'close']);

const key = Deno.env.get('ANTHROPIC_API_KEY');
if (!key) {
  console.error('ANTHROPIC_API_KEY is not set. Put it in supabase/functions/.env (never in chat or Git).');
  Deno.exit(1);
}

const read = (path: string) => Deno.readTextFileSync(new URL(`../${path}`, import.meta.url));
const refs = buildRefs(
  JSON.parse(read('data/places.json')),
  JSON.parse(read('data/tags.json')),
  JSON.parse(read('data/calendar-events.json')),
);
const cases: Case[] = read('evals/search-cases.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l));

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
}

function sameValue(field: string, expected: unknown, actual: unknown): boolean {
  if (field === 'cannot_filter') {
    const got = (actual as string[]).map(words);
    return (expected as string[]).every((item) => {
      const want = words(item);
      return got.some((g) => want.filter((w) => g.includes(w)).length >= Math.ceil(want.length / 2));
    });
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    const norm = (v: unknown) => String(v).toLowerCase();
    const a = actual.map(norm).sort();
    return expected.map(norm).sort().every((v, i) => v === a[i]);
  }
  if (typeof expected === 'string' && typeof actual === 'string') return expected.toLowerCase() === actual.toLowerCase();
  return expected === actual;
}

function isSet(v: unknown): boolean {
  return v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0);
}

/** Budget, date or place in the answer that the case does not expect and the guest did not have before. */
function invented(c: Case, p: ParsedSearch): string[] {
  const out: string[] = [];
  const groups: [string, string[]][] = [
    ['budget', ['budget_min_naira', 'budget_max_naira']],
    ['dates', ['check_in', 'check_out', 'window_from', 'window_to']],
    ['place', ['places', 'near']],
  ];
  const expect = c.expect as Record<string, unknown>;
  const current = (c.current ?? {}) as Record<string, unknown>;
  for (const [name, fields] of groups) {
    const allowed = fields.some((f) => isSet(expect[f]) || isSet(current[f]));
    if (!allowed && fields.some((f) => isSet((p as Record<string, unknown>)[f]))) out.push(name);
  }
  return out;
}

const call = clientParse(key);
const perField = new Map<string, { right: number; total: number }>();
let coreCases = 0, corePass = 0, allPass = 0, notSearch = 0, notSearchPass = 0, inventions = 0;
let slow = 0, failed = 0;
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const misses: string[] = [];
const times: number[] = [];

console.log(`Model ${MODEL}, ${cases.length} cases\n`);
for (const c of cases) {
  const started = performance.now();
  const result: ParseResult | null = await parseWithClaude(
    call,
    { text: c.text, refs, today: c.today, current: c.current },
    { now: () => performance.now(), deadline: performance.now() + EVAL_TIME_MS },
  );
  const ms = performance.now() - started;
  times.push(ms);
  if (ms > PRODUCTION_TIME_MS) slow += 1;

  if (!result) {
    failed += 1;
    misses.push(`${c.id}: no usable answer (production would use the simple parser)`);
    for (const field of Object.keys(c.expect)) {
      const s = perField.get(field) ?? { right: 0, total: 0 };
      s.total += 1;
      perField.set(field, s);
    }
    if (Object.keys(c.expect).some((f) => CORE.has(f))) coreCases += 1;
    if (c.expect.intent === 'not_a_search') notSearch += 1;
    continue;
  }

  const p = result.parsed;
  usage.input += result.usage.input_tokens;
  usage.output += result.usage.output_tokens;
  usage.cacheRead += result.usage.cache_read_input_tokens ?? 0;
  usage.cacheWrite += result.usage.cache_creation_input_tokens ?? 0;

  let caseAll = true, caseCore = true, hasCore = false;
  for (const [field, expected] of Object.entries(c.expect)) {
    const ok = sameValue(field, expected, (p as Record<string, unknown>)[field]);
    const s = perField.get(field) ?? { right: 0, total: 0 };
    s.total += 1;
    if (ok) s.right += 1;
    perField.set(field, s);
    if (!ok) {
      caseAll = false;
      misses.push(`${c.id} ${field}: expected ${JSON.stringify(expected)}, got ${JSON.stringify((p as Record<string, unknown>)[field])}`);
    }
    if (CORE.has(field)) {
      hasCore = true;
      if (!ok) caseCore = false;
    }
  }
  if (hasCore) {
    coreCases += 1;
    if (caseCore) corePass += 1;
  }
  if (caseAll) allPass += 1;
  if (c.expect.intent === 'not_a_search') {
    notSearch += 1;
    if (p.intent === 'not_a_search') notSearchPass += 1;
  }
  const made = invented(c, p);
  if (made.length) {
    inventions += 1;
    misses.push(`${c.id}: invented ${made.join(', ')}`);
  }
}

const pct = (a: number, b: number) => (b === 0 ? 100 : (100 * a) / b);
console.log('Field'.padEnd(20), 'Right'.padStart(8), '  %');
for (const [field, s] of [...perField].sort()) {
  console.log(field.padEnd(20), `${s.right}/${s.total}`.padStart(8), pct(s.right, s.total).toFixed(0).padStart(4));
}

const marks = [
  ['Place, dates, guests, budget', pct(corePass, coreCases), 95, `${corePass}/${coreCases}`],
  ['Every field in the case', pct(allPass, cases.length), 85, `${allPass}/${cases.length}`],
  ['not_a_search cases', pct(notSearchPass, notSearch), 100, `${notSearchPass}/${notSearch}`],
  ['Never invents budget, date, place', pct(cases.length - inventions, cases.length), 100, `${cases.length - inventions}/${cases.length}`],
] as const;
console.log('\nPass marks');
let passed = true;
for (const [name, value, need, count] of marks) {
  const ok = value >= need;
  if (!ok) passed = false;
  console.log(`${ok ? 'PASS' : 'MISS'}  ${name.padEnd(36)} ${count.padStart(6)}  ${value.toFixed(1)}% (needs ${need}%)`);
}

if (misses.length) {
  console.log('\nWrong answers');
  for (const m of misses) console.log(`  ${m}`);
}

const sorted = [...times].sort((a, b) => a - b);
const cost =
  (usage.input * PRICE.input + usage.output * PRICE.output + usage.cacheRead * PRICE.cacheRead +
    usage.cacheWrite * PRICE.cacheWrite) / 1_000_000;
const answered = cases.length - failed;
console.log('\nTime and cost');
console.log(`  Median ${Math.round(sorted[Math.floor(sorted.length / 2)]!)} ms, slowest ${Math.round(sorted.at(-1)!)} ms, over 5 s: ${slow}, no answer: ${failed}`);
console.log(`  Tokens: ${usage.input} in, ${usage.cacheRead} read from cache, ${usage.cacheWrite} written to cache, ${usage.output} out`);
console.log(`  About $${cost.toFixed(4)} this run, $${answered ? ((cost / answered) * 1000).toFixed(2) : '?'} per 1,000 searches`);

if (failed === cases.length) {
  console.log('\nNo case got an answer. Check the key in supabase/functions/.env and the account\'s credit.');
}

Deno.exit(passed ? 0 : 1);
