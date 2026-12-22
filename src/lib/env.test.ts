import { MissingEnvError, readEnv } from './env';

const good = {
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
};

describe('readEnv', () => {
  it('returns the values when everything is set', () => {
    expect(readEnv(good)).toEqual(good);
  });

  it('names every missing value in one clear message', () => {
    expect(() => readEnv({})).toThrow(MissingEnvError);
    try {
      readEnv({});
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('EXPO_PUBLIC_SUPABASE_URL');
      expect(message).toContain('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
      expect(message).toContain('.env.local');
    }
  });

  it('treats blank values as missing', () => {
    expect(() => readEnv({ ...good, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '  ' })).toThrow(
      /EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });

  it('rejects a URL that is not a web address', () => {
    expect(() => readEnv({ ...good, EXPO_PUBLIC_SUPABASE_URL: 'localhost' })).toThrow(
      /EXPO_PUBLIC_SUPABASE_URL/,
    );
  });

  it('never puts a value in the message, so keys cannot leak into logs', () => {
    try {
      readEnv({ ...good, EXPO_PUBLIC_SUPABASE_URL: 'not-a-url-secretish' });
    } catch (error) {
      expect((error as Error).message).not.toContain('not-a-url-secretish');
    }
  });
});
