// On a weak network a request can hang for minutes. After this long it fails, so the screen can
// say so and offer "Try again".
export const REQUEST_MS = 20_000;

export function timedFetch(ms = REQUEST_MS, fetchFn?: typeof fetch): typeof fetch {
  return (input, init) => {
    const stop = new AbortController();
    const outer = init?.signal;
    if (outer?.aborted) stop.abort();
    outer?.addEventListener('abort', () => stop.abort());
    const timer = setTimeout(() => stop.abort(), ms);
    const answer = (fetchFn ?? fetch)(input, { ...init, signal: stop.signal });
    // React Native has read the whole answer by now, so nothing is left to hang.
    return answer.finally(() => clearTimeout(timer));
  };
}
