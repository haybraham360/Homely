// On a weak network a request can hang for minutes. After this long it fails, so the screen can
// say so and offer "Try again".
export const REQUEST_MS = 20_000;

const NO_BODY = [204, 205, 304];

/**
 * fetch, but it answers only once the whole body has arrived. Expo's fetch answers as soon as the
 * first part does, so a time limit that ends there would miss a connection that stalls halfway.
 */
export async function wholeFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const signal = init?.signal;
  let stop = () => {};
  const stopped = new Promise<never>((_ok, no) => {
    // Named AbortError because Supabase's client tries any other failure three more times.
    stop = () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop);
  });
  const whole = async () => {
    const answer = await fetchFn(input, init);
    if (NO_BODY.includes(answer.status)) return answer;
    const text = await answer.text();
    const { status, statusText, headers } = answer;
    return new Response(text, { status, statusText, headers });
  };
  try {
    return await Promise.race([whole(), stopped]);
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

export function timedFetch(ms = REQUEST_MS, fetchFn?: typeof fetch): typeof fetch {
  return (input, init) => {
    const stop = new AbortController();
    const outer = init?.signal;
    if (outer?.aborted) stop.abort();
    outer?.addEventListener('abort', () => stop.abort());
    const timer = setTimeout(() => stop.abort(), ms);
    return wholeFetch(input, { ...init, signal: stop.signal }, fetchFn).finally(() =>
      clearTimeout(timer),
    );
  };
}
