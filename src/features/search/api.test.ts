import { postSearch, SearchError } from './api';
import { EMPTY_FILTERS, listing, response } from './test-data';

const deps = { url: 'http://127.0.0.1:54321', publishableKey: 'sb_publishable_test' };

function replying(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SearchError);
    return (error as SearchError).code;
  }
  throw new Error('should have thrown');
}

jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: jest.fn(async () => ({ data: { session: null } })) } },
}));

describe('postSearch', () => {
  it('sends the key in apikey, and no Authorization when signed out', async () => {
    const { calls, fetchFn } = replying(200, response());
    await postSearch({ text: '2 bedroom lekki', filters: null }, { ...deps, fetchFn });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(calls[0]!.url).toBe('http://127.0.0.1:54321/functions/v1/search');
    expect(headers.apikey).toBe('sb_publishable_test');
    expect(headers.authorization).toBeUndefined();
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      text: '2 bedroom lekki',
      filters: null,
      offset: 0,
    });
  });

  it("signed in, sends the person's token in Authorization and the key still in apikey", async () => {
    const { supabase } = jest.requireMock('@/lib/supabase');
    supabase.auth.getSession.mockResolvedValueOnce({
      data: { session: { access_token: 'token-1' } },
    });
    const { calls, fetchFn } = replying(200, response());
    await postSearch({ text: 'studio in yaba', filters: null }, { ...deps, fetchFn });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer token-1');
    expect(headers.apikey).toBe('sb_publishable_test');
  });

  it('a sign-in that cannot be read still searches, signed out', async () => {
    const { supabase } = jest.requireMock('@/lib/supabase');
    supabase.auth.getSession.mockRejectedValueOnce(new Error('storage'));
    const { calls, fetchFn } = replying(200, response());
    await postSearch({ text: 'studio in yaba', filters: null }, { ...deps, fetchFn });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('reads the stays back', async () => {
    const { fetchFn } = replying(200, response({ listings: [listing()], total: 1 }));
    const result = await postSearch({ text: null, filters: EMPTY_FILTERS }, { ...deps, fetchFn });
    expect(result.listings[0]!.title).toBe('Quiet two-bedroom off Admiralty Way');
    expect(result.total).toBe(1);
  });

  it('turns server errors into the app’s own codes', async () => {
    const cases: [number, string][] = [
      [429, 'rate_limited'],
      [400, 'invalid_request'],
      [401, 'invalid_request'],
      [500, 'unavailable'],
    ];
    for (const [status, code] of cases) {
      const { fetchFn } = replying(status, { error: { code: 'x', message: 'raw server words' } });
      expect(await codeOf(postSearch({ text: 'x', filters: null }, { ...deps, fetchFn }))).toBe(
        code,
      );
    }
  });

  it('says offline when there is no connection', async () => {
    const fetchFn = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    expect(await codeOf(postSearch({ text: 'x', filters: null }, { ...deps, fetchFn }))).toBe(
      'offline',
    );
  });

  it('refuses an answer that does not match the contract', async () => {
    const { fetchFn } = replying(200, { outcome: 'results' });
    expect(await codeOf(postSearch({ text: 'x', filters: null }, { ...deps, fetchFn }))).toBe(
      'unavailable',
    );
  });

  it('says unavailable, not offline, when the answer takes too long', async () => {
    jest.useFakeTimers();
    const fetchFn = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;
    const pending = codeOf(postSearch({ text: 'x', filters: null }, { ...deps, fetchFn }));
    await jest.advanceTimersByTimeAsync(15_000);
    expect(await pending).toBe('unavailable');
    jest.useRealTimers();
  });
});
