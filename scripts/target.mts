// Which database a script talks to: the local one, unless both settings for a hosted one are set.
// The caller still has to pass checkTarget(), which wants the hosted project named.
import { execFileSync } from 'node:child_process';

/** Whether anyone may sign in without an email. Supabase says so to whoever has a key. */
export async function anonymousSignIns(url: string, key: string): Promise<boolean> {
  const answer = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: key },
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) throw new Error('The sign-in settings could not be read.');
  const settings = (await answer.json()) as { external?: { anonymous_users?: boolean } };
  return settings.external?.anonymous_users === true;
}

export function target(): { url: string; key: string } {
  const url = process.env.HOMELY_SUPABASE_URL;
  const key = process.env.HOMELY_SUPABASE_SECRET_KEY;
  if (url && key) return { url, key };
  if (url || key) {
    throw new Error('Set both HOMELY_SUPABASE_URL and HOMELY_SUPABASE_SECRET_KEY, or neither.');
  }
  try {
    const raw = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const status = JSON.parse(raw.slice(raw.indexOf('{'))) as Record<string, string>;
    return { url: status.API_URL!, key: status.SECRET_KEY! };
  } catch {
    throw new Error('The local database is not running. Start it with `npm run db:start`.');
  }
}
