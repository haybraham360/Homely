// `npm run seed`: loads data/ into the LOCAL database.
//
// - Creates 4 sample hosts and 1 test guest (sign in with their email code locally).
// - Loads places, tags, holidays, then the 26 sample stays with their private details.
// - Turns on allow_sample_listings, because this is the local database.
// - Safe to run again: everything is matched on a stable key and updated, never duplicated.
//
// It only ever writes to the local Supabase started by `npm run db:start`. Hosted projects
// get their own guarded path: `npm run online:demo`. Never prints keys.
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import { loadSamples } from './sample-data.mts';

function localTarget(): { url: string; secretKey: string } {
  let raw: string;
  try {
    raw = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error('The local database is not running. Start it with `npm run db:start`.');
  }
  const status = JSON.parse(raw.slice(raw.indexOf('{'))) as Record<string, unknown>;
  const url = String(status.API_URL ?? '');
  const secretKey = String(status.SECRET_KEY ?? '');
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing to seed ${url || 'an unknown database'}: it is not the local one.`);
  }
  if (!secretKey) throw new Error('The local database did not report its secret key.');
  return { url, secretKey };
}

async function main() {
  const target = localTarget();
  console.log(`Seeding the LOCAL database at ${target.url}`);
  const db = createClient<Database>(target.url, target.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  await loadSamples(db);
  console.log('Done.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
