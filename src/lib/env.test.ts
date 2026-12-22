import { MissingEnvError, readEnv } from './env';

const good = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
};

function messageOf(source: Record<string, string | undefined>): string {
  try {
    readEnv(source);
  } catch (error) {
    expect(error).toBeInstanceOf(MissingEnvError);
    return (error as Error).message;
  }
  throw new Error('readEnv should have thrown');
}

describe('readEnv', () => {
  it('returns the values when everything is set', () => {
    expect(readEnv(good)).toEqual(good);
  });

  it('names every missing value in one clear message', () => {
    const message = messageOf({});
    expect(message).toContain('EXPO_PUBLIC_SUPABASE_URL');
    expect(message).toContain('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    expect(message).toContain('.env.local');
  });

  it('treats blank values as missing', () => {
    expect(messageOf({ ...good, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '  ' })).toContain(
      'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    );
  });

  it('rejects a URL that is not a web address', () => {
    expect(messageOf({ ...good, EXPO_PUBLIC_SUPABASE_URL: 'localhost' })).toContain(
      'EXPO_PUBLIC_SUPABASE_URL',
    );
  });

  it.each([
    'http://127.0.0.1:54321',
    'http://localhost:54321',
    'http://192.168.1.20:54321',
    'http://10.0.2.2:54321',
    'http://172.20.0.5:54321',
  ])('allows plain http for the local database at %s', (url) => {
    expect(readEnv({ ...good, EXPO_PUBLIC_SUPABASE_URL: url }).EXPO_PUBLIC_SUPABASE_URL).toBe(url);
  });

  it.each(['http://abcdefgh.supabase.co', 'http://172.32.0.1:54321', 'ftp://127.0.0.1'])(
    'refuses %s, because a hosted database must use https',
    (url) => {
      expect(messageOf({ ...good, EXPO_PUBLIC_SUPABASE_URL: url })).toContain(
        'EXPO_PUBLIC_SUPABASE_URL',
      );
    },
  );

  it('never puts a value in the message, so keys cannot leak into logs', () => {
    expect(messageOf({ ...good, EXPO_PUBLIC_SUPABASE_URL: 'not-a-url-secretish' })).not.toContain(
      'not-a-url-secretish',
    );
  });
});
