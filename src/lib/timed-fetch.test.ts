import { timedFetch } from './timed-fetch';

/** Never answers, like a phone with one bar. */
const hangs = ((_url: string, init: RequestInit) =>
  new Promise((_ok, no) => {
    const stop = () => no(new Error('aborted'));
    if (init.signal?.aborted) stop();
    init.signal?.addEventListener('abort', stop);
  })) as unknown as typeof fetch;

it('gives up on a request that hangs', async () => {
  await expect(timedFetch(10, hangs)('https://x.test')).rejects.toMatchObject({
    name: 'AbortError',
  });
});

it('still stops when the caller stops it, and passes an answer on', async () => {
  const caller = new AbortController();
  const asked = timedFetch(60_000, hangs)('https://x.test', { signal: caller.signal });
  caller.abort();
  await expect(asked).rejects.toThrow('aborted');
  const answer = async () => new Response('{"a":1}', { status: 201 });
  const got = await timedFetch(60_000, answer)('https://x.test');
  expect(got.status).toBe(201);
  await expect(got.json()).resolves.toEqual({ a: 1 });
});

it('gives up when the answer starts and then stalls', async () => {
  const stalls = async () =>
    ({ status: 200, text: () => new Promise<string>(() => {}) }) as unknown as Response;
  await expect(timedFetch(10, stalls)('https://x.test')).rejects.toThrow('aborted');
});

it('passes on an answer that has no body', async () => {
  const empty = async () => new Response(null, { status: 204 });
  await expect(timedFetch(60_000, empty)('https://x.test')).resolves.toMatchObject({ status: 204 });
});
