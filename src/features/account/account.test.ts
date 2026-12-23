import { checkLastName, deleteWords, type DeleteErrorCode } from './account';
import { AccountError, deleteAccount } from './api';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn(async () => ({ data: { session: { access_token: 'token-1' } } })) },
  },
}));

describe('checkLastName', () => {
  it('is optional', () => {
    expect(checkLastName('   ')).toEqual({ ok: true, value: '' });
  });
  it('is trimmed and kept to 60 characters', () => {
    expect(checkLastName(' Ọkàfọ̀ ')).toEqual({ ok: true, value: 'Ọkàfọ̀' });
    expect(checkLastName('a'.repeat(61))).toEqual({
      ok: false,
      error: 'Use 60 characters or fewer.',
    });
  });
});

describe('deleteWords', () => {
  const codes: DeleteErrorCode[] = [
    'has_upcoming_booking',
    'host_contact_support',
    'not_signed_in',
    'offline',
    'unavailable',
  ];
  it.each(codes)('%s says what to do next, without "Oops", "Sorry" or "!"', (code) => {
    expect(deleteWords(code)).not.toMatch(/oops|sorry|!/i);
  });
  it('an upcoming stay says to cancel or finish it first (docs/10)', () => {
    expect(deleteWords('has_upcoming_booking')).toBe(
      'You have a booked stay. Cancel it or wait until it has finished, then delete your account.',
    );
  });
});

function replying(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const deps = { url: 'http://127.0.0.1:54321', publishableKey: 'sb_publishable_test' };

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AccountError);
    return (error as AccountError).code;
  }
  throw new Error('should have thrown');
}

describe('deleteAccount', () => {
  it('sends the key in apikey and the person in Authorization', async () => {
    const { calls, fetchFn } = replying(200, { deleted: true });
    await deleteAccount({ ...deps, fetchFn });
    expect(calls[0]!.url).toBe('http://127.0.0.1:54321/functions/v1/delete-account');
    expect(calls[0]!.init.method).toBe('POST');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.apikey).toBe('sb_publishable_test');
    expect(headers.authorization).toBe('Bearer token-1');
  });

  it('reads each refusal by its code', async () => {
    for (const code of ['has_upcoming_booking', 'host_contact_support'] as const) {
      const { fetchFn } = replying(409, { error: { code } });
      expect(await codeOf(deleteAccount({ ...deps, fetchFn }))).toBe(code);
    }
    expect(
      await codeOf(
        deleteAccount({ ...deps, ...replying(401, { error: { code: 'not_signed_in' } }) }),
      ),
    ).toBe('not_signed_in');
  });

  it('anything unexpected is unavailable, never the server’s own words', async () => {
    expect(
      await codeOf(deleteAccount({ ...deps, ...replying(500, { error: { code: 'whatever' } }) })),
    ).toBe('unavailable');
    expect(await codeOf(deleteAccount({ ...deps, ...replying(200, { nope: 1 }) }))).toBe(
      'unavailable',
    );
  });

  it('a failed connection is offline', async () => {
    const fetchFn = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    expect(await codeOf(deleteAccount({ ...deps, fetchFn }))).toBe('offline');
  });

  it('signed out sends nothing', async () => {
    const { supabase } = jest.requireMock('@/lib/supabase');
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: null } });
    const { calls, fetchFn } = replying(200, { deleted: true });
    expect(await codeOf(deleteAccount({ ...deps, fetchFn }))).toBe('not_signed_in');
    expect(calls).toHaveLength(0);
  });
});
