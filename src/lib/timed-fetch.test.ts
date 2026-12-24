import { timedFetch } from './timed-fetch';

/** Never answers, like a phone with one bar. */
const hangs = ((_url: string, init: RequestInit) =>
  new Promise((_ok, no) => {
    const stop = () => no(new Error('aborted'));
    if (init.signal?.aborted) stop();
    init.signal?.addEventListener('abort', stop);
  })) as unknown as typeof fetch;

it('gives up on a request that hangs', async () => {
  await expect(timedFetch(10, hangs)('https://x.test')).rejects.toThrow('aborted');
});

it('still stops when the caller stops it, and passes an answer on', async () => {
  const caller = new AbortController();
  const asked = timedFetch(60_000, hangs)('https://x.test', { signal: caller.signal });
  caller.abort();
  await expect(asked).rejects.toThrow('aborted');
  const answer = { ok: true } as Response;
  await expect(timedFetch(60_000, async () => answer)('https://x.test')).resolves.toBe(answer);
});
