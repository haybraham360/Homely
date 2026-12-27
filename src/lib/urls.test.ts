import { getEnv } from './env';
import { parseUrl } from './urls';

it('reads an address, or says it is not one, in browsers from before 2024 too', () => {
  const newer = URL.canParse;
  // Chrome 113, for one, doesn't have it.
  Object.assign(URL, { canParse: undefined });
  try {
    expect(parseUrl('https://homely.test/a')?.hostname).toBe('homely.test');
    expect(parseUrl('homely')).toBeNull();
    expect(getEnv().EXPO_PUBLIC_SUPABASE_URL).toMatch(/^http/);
  } finally {
    Object.assign(URL, { canParse: newer });
  }
});
