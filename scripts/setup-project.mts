// `npm run setup:project -- --project <its name>`: loads the lists the app needs (places, tags and
// holidays, from data/) into a hosted project. Never people, stays or settings.
//
// - Needs HOMELY_SUPABASE_URL and HOMELY_SUPABASE_SECRET_KEY, and the project named.
// - Without them it uses the local database. Safe to run again: it updates, never duplicates.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import { checkTarget } from './stays-file.ts';
import { target } from './target.mts';

type Tables = Database['public']['Tables'];
const read = <T,>(name: string) =>
  JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8')) as T[];

try {
  const { values } = parseArgs({ options: { project: { type: 'string' } } });
  const { url, key } = target();
  const kind = checkTarget(url, values.project);
  console.log(
    `Loading into the ${kind === 'local' ? 'LOCAL' : `HOSTED "${values.project}"`} database`,
  );
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const places = read<Tables['places']['Insert']>('places.json');
  const tags = read<Tables['tags']['Insert']>('tags.json');
  const events = read<Tables['calendar_events']['Insert']>('calendar-events.json');
  for (const [name, request] of [
    ['places', db.from('places').upsert(places, { onConflict: 'slug' })],
    ['tags', db.from('tags').upsert(tags, { onConflict: 'slug' })],
    ['holidays', db.from('calendar_events').upsert(events, { onConflict: 'slug,year' })],
  ] as const) {
    const { error } = await request;
    if (error) throw new Error(`${name} could not be saved: ${error.message}`);
  }
  console.log(`${places.length} places, ${tags.length} tags, ${events.length} holidays`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
