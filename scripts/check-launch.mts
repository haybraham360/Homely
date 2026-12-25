// `npm run check:launch -- --project <its name>`: is this project ready for real guests (docs/12)?
// Only reads. Prints counts, never a person, a stay or a key. Uses the same settings as import:stays.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import { todayInLagos } from '../supabase/functions/_shared/dates.ts';
import { forYou, launchLines, type Project } from './launch-checks.ts';
import { checkTarget } from './stays-file.ts';
import { anonymousSignIns, target } from './target.mts';

const FUNCTIONS = [
  'search',
  'create-booking',
  'check-payment',
  'cancel-booking',
  'delete-account',
  'paystack-webhook',
  'payment-return',
  'jobs',
];
const read = <T,>(name: string) =>
  JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8')) as T[];

/** Ours refuse a DELETE with 405. A function that isn't there answers 404. */
async function missing(url: string): Promise<string[]> {
  const answers = await Promise.all(
    FUNCTIONS.map(async (name) => {
      const answer = await fetch(`${url}/functions/v1/${name}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      await answer?.body?.cancel();
      return answer?.status === 405 ? null : name;
    }),
  );
  return answers.filter((name) => name !== null);
}

/** demo-pay says 404 wherever pretend payments are off. No answer at all is not a no. */
async function takesDemoPayments(url: string): Promise<boolean> {
  const answer = await fetch(`${url}/functions/v1/demo-pay`, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!answer) throw new Error('The demo-pay function did not answer. Try again.');
  await answer.body?.cancel();
  return answer.status !== 404;
}

async function look(url: string, key: string): Promise<Project> {
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const [demoPayments, demoGuests] = await Promise.all([
    takesDemoPayments(url),
    anonymousSignIns(url, key),
  ]);
  const [settings, stays, places, tags, events, roles, phones, taxes, functionsMissing] =
    await Promise.all([
      db.from('app_settings').select('allow_sample_listings, bookings_enabled').single(),
      db.from('listings').select('is_sample, status'),
      db.from('places').select('slug'),
      db.from('tags').select('slug'),
      db.from('calendar_events').select('slug, year, ends_on'),
      db.from('user_roles').select('user_id, role'),
      db.from('push_tokens').select('user_id'),
      db.from('tax_rules').select('name').eq('is_active', true),
      missing(url),
    ]);
  for (const r of [settings, stays, places, tags, events, roles, phones, taxes]) {
    if (r.error) throw new Error('The database could not be read. Are all the migrations there?');
  }
  const has = (rows: { slug: string }[] | null) => new Set((rows ?? []).map((r) => r.slug));
  const [placeSlugs, tagSlugs] = [has(places.data), has(tags.data)];
  const eventKeys = new Set((events.data ?? []).map((e) => `${e.slug} ${e.year}`));
  const operators = new Set(
    (roles.data ?? []).filter((r) => r.role === 'operator').map((r) => r.user_id),
  );
  return {
    allowSamples: settings.data!.allow_sample_listings,
    bookingsEnabled: settings.data!.bookings_enabled,
    sampleStays: stays.data!.filter((s) => s.is_sample).length,
    demoPayments,
    demoGuests,
    publishedStays: stays.data!.filter((s) => s.status === 'published' && !s.is_sample).length,
    missingLists:
      read<{ slug: string }>('places.json').filter((p) => !placeSlugs.has(p.slug)).length +
      read<{ slug: string }>('tags.json').filter((t) => !tagSlugs.has(t.slug)).length +
      read<{ slug: string; year: number }>('calendar-events.json').filter(
        (e) => !eventKeys.has(`${e.slug} ${e.year}`),
      ).length,
    holidaysUntil:
      (events.data ?? [])
        .map((e) => e.ends_on)
        .sort()
        .at(-1) ?? null,
    operators: operators.size,
    operatorsWithPhone: new Set(
      (phones.data ?? []).map((p) => p.user_id).filter((id) => operators.has(id)),
    ).size,
    hosts: (roles.data ?? []).filter((r) => r.role === 'host').length,
    activeTaxRules: (taxes.data ?? []).map((t) => t.name),
    functionsMissing,
  };
}

try {
  const { values } = parseArgs({ options: { project: { type: 'string' } } });
  const { url, key } = target();
  const kind = checkTarget(url, values.project);
  console.log(
    `Looking at the ${kind === 'local' ? 'LOCAL' : `HOSTED "${values.project}"`} project\n`,
  );
  const project = await look(url, key);
  const lines = launchLines(project, todayInLagos());
  for (const { ok, text } of lines) console.log(`${ok ? 'ok      ' : 'NOT YET '} ${text}`);
  console.log('\nFor you to confirm:');
  for (const text of forYou(project)) console.log(`- ${text}`);
  if (lines.some((l) => !l.ok)) process.exit(1);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
