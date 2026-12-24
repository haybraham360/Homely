// Which database a script talks to: the local one, unless both settings for a hosted one are set.
// The caller still has to pass checkTarget(), which wants the hosted project named.
import { execFileSync } from 'node:child_process';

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
