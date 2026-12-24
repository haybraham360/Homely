import Anthropic from '@anthropic-ai/sdk';
import { assert, assertEquals } from './assert.ts';
import { MODEL, parseWithClaude, readParsed, type ParseFn } from './parser.ts';
import { TODAY, parsed, refs } from './test-data.ts';

const input = { text: '2 bed lekki', refs, today: TODAY, current: null };
const good = parsed({ places: ['lekki'], bedrooms_min: 2 });
const reply = (over: Record<string, unknown> = {}) => ({
  stop_reason: 'end_turn',
  parsed_output: good,
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  ...over,
});

/** A clock the fake calls move forward. */
function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

Deno.test('sends the cached fixed part first and the guest text as data', async () => {
  let seen: Record<string, unknown> | null = null;
  let timeout = 0;
  const call: ParseFn = (params, options) => {
    seen = params as unknown as Record<string, unknown>;
    timeout = options.timeout;
    return Promise.resolve(reply() as never);
  };
  const c = clock();
  const out = await parseWithClaude(call, input, { now: c.now, deadline: 5000 });
  assertEquals(out?.parsed, good);
  const p = seen as unknown as {
    model: string;
    system: { text: string; cache_control?: unknown }[];
    messages: { content: string }[];
    thinking: unknown;
    output_config: { effort: string };
  };
  assertEquals(p.model, MODEL);
  assertEquals(p.system.length, 2);
  assertEquals(p.system[0]!.cache_control, { type: 'ephemeral' });
  assertEquals(p.system[1]!.cache_control, undefined);
  assertEquals(p.messages[0]!.content, '<request>2 bed lekki</request>');
  assertEquals(p.thinking, { type: 'disabled' });
  assertEquals(p.output_config.effort, 'low');
  assertEquals(timeout, 5000);
});

Deno.test('only end_turn answers are used', async () => {
  for (const stop_reason of ['max_tokens', 'refusal', 'stop_sequence']) {
    const call: ParseFn = () => Promise.resolve(reply({ stop_reason }) as never);
    assertEquals(await parseWithClaude(call, input, { now: clock().now, deadline: 5000 }), null, stop_reason);
  }
});

Deno.test('the answer is checked again with Zod', async () => {
  const call: ParseFn = () => Promise.resolve(reply({ parsed_output: { ...good, guests: 'two' } }) as never);
  assertEquals(await parseWithClaude(call, input, { now: clock().now, deadline: 5000 }), null);
});

Deno.test('overload or server error: one retry, only if 2 seconds remain', async () => {
  for (const status of [529, 500, 503]) {
    const c = clock();
    let calls = 0;
    const call: ParseFn = () => {
      calls += 1;
      if (calls === 1) {
        c.advance(1000);
        return Promise.reject(Anthropic.APIError.generate(status, undefined, 'busy', new Headers()));
      }
      return Promise.resolve(reply() as never);
    };
    const out = await parseWithClaude(call, input, { now: c.now, deadline: 5000 });
    assertEquals([calls, out?.parsed], [2, good], String(status));
  }

  const late = clock();
  let lateCalls = 0;
  const slow: ParseFn = () => {
    lateCalls += 1;
    late.advance(3500);
    return Promise.reject(Anthropic.APIError.generate(529, undefined, 'busy', new Headers()));
  };
  assertEquals(await parseWithClaude(slow, input, { now: late.now, deadline: 5000 }), null);
  assertEquals(lateCalls, 1);
});

Deno.test('other errors are not retried', async () => {
  for (const error of [
    Anthropic.APIError.generate(400, undefined, 'bad', new Headers()),
    Anthropic.APIError.generate(429, undefined, 'slow down', new Headers()),
    new Anthropic.APIConnectionTimeoutError(),
    new Error('anything else'),
  ]) {
    let calls = 0;
    const call: ParseFn = () => {
      calls += 1;
      return Promise.reject(error);
    };
    assertEquals(await parseWithClaude(call, input, { now: clock().now, deadline: 5000 }), null);
    assertEquals(calls, 1);
  }
});

Deno.test('no time left means no call', async () => {
  let calls = 0;
  const call: ParseFn = () => {
    calls += 1;
    return Promise.resolve(reply() as never);
  };
  assertEquals(await parseWithClaude(call, input, { now: () => 5000, deadline: 5000 }), null);
  assertEquals(calls, 0);
});

Deno.test('readParsed lower-cases enum values before checking', () => {
  const out = readParsed(
    JSON.stringify({ ...good, intent: 'Search', sort: 'PRICE_LOW', amenities: ['Pool'], vibes: ['Quiet'], property_types: ['Villa'], budget_basis: 'Per_Night' }),
  );
  assertEquals(
    [out.intent, out.sort, out.amenities, out.vibes, out.property_types, out.budget_basis],
    ['search', 'price_low', ['pool'], ['quiet'], ['villa'], 'per_night'],
  );
});

Deno.test('readParsed throws on anything that is not the schema', () => {
  let threw = 0;
  for (const bad of ['not json', '{}', JSON.stringify({ ...good, amenities: ['jacuzzi'] })]) {
    try {
      readParsed(bad);
    } catch {
      threw += 1;
    }
  }
  assert(threw === 3, `threw ${threw} times`);
});

Deno.test('says why it failed, in a fixed word and never the message', async () => {
  const reasons: string[] = [];
  const call: ParseFn = () => Promise.reject(new Anthropic.APIError(401, undefined, 'secret words the guest typed', new Headers()));
  await parseWithClaude(call, input, { now: () => 0, deadline: 5000, failed: (r) => reasons.push(r) });
  assertEquals(reasons, ['http_401']);
});
