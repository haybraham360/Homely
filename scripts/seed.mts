// `npm run seed`: loads data/ into the LOCAL database.
//
// - Creates 4 sample hosts and 1 test guest (sign in with their email code locally).
// - Loads places, tags, holidays, then the 26 sample stays with their private details.
// - Turns on allow_sample_listings, because this is the local database.
// - Safe to run again: everything is matched on a stable key and updated, never duplicated.
//
// It only ever writes to the local Supabase started by `npm run db:start`. Hosted projects
// (staging, production) get their own guarded path in a later phase. Never prints keys.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';

import type { Database } from '../src/lib/database.types.ts';

type Json = Record<string, unknown>;
type Insert<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Insert'];
type SampleListing = Omit<Insert<'listings'>, 'host_id' | 'external_ref'> & {
  external_ref: string;
  host_key: string;
  private: Omit<Insert<'listing_private'>, 'listing_id'>;
};

const SAMPLE_HOSTS: Record<string, { email: string; firstName: string }> = {
  'sample-host-1': { email: 'host1@sample.homely.test', firstName: 'Adaeze' },
  'sample-host-2': { email: 'host2@sample.homely.test', firstName: 'Tunde' },
  'sample-host-3': { email: 'host3@sample.homely.test', firstName: 'Ifeoma' },
  'sample-host-4': { email: 'host4@sample.homely.test', firstName: 'Musa' },
};
const TEST_GUEST = { email: 'guest@sample.homely.test', firstName: 'Kemi' };
/** The import and the app use the same store and the same two widths (src/lib/photos.ts). */
const BUCKET = 'stay-photos';
const WIDTHS = [640, 1600];
/** Free stock photos, not of real places in Nigeria. data/sample-photos.json says where from. */
type SamplePhotos = {
  photos: Record<string, { alt: string; source: string; license: string }>;
  stays: Record<string, string[]>;
};

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')) as T;
}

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
  const status = JSON.parse(raw.slice(raw.indexOf('{'))) as Json;
  const url = String(status.API_URL ?? '');
  const secretKey = String(status.SECRET_KEY ?? '');
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing to seed ${url || 'an unknown database'}: it is not the local one.`);
  }
  if (!secretKey) throw new Error('The local database did not report its secret key.');
  return { url, secretKey };
}

/** Throws on an error. Writes without `.select()` return no data, which is fine. */
async function check<R extends { data: unknown; error: { message?: string } | null }>(
  label: string,
  request: PromiseLike<R>,
): Promise<R['data']> {
  const { data, error } = await request;
  if (error) throw new Error(`${label} failed: ${error.message ?? 'unknown error'}`);
  return data;
}

async function ensureUser(
  db: SupabaseClient<Database>,
  email: string,
  firstName: string,
): Promise<string> {
  // Local only: a few users, so one page of the list is enough.
  const { users } = await check(
    'listing users',
    db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  );
  const existing = users.find((user) => user.email === email);
  if (existing) return existing.id;
  const { user } = await check(
    `creating ${email}`,
    db.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { first_name: firstName },
    }),
  );
  if (!user) throw new Error(`creating ${email} returned no user`);
  return user.id;
}

async function uploadPhotos(db: SupabaseClient<Database>, names: string[]) {
  const { error } = await db.storage.createBucket(BUCKET, {
    public: true,
    allowedMimeTypes: ['image/jpeg'],
    fileSizeLimit: '5MB',
  });
  if (error && !/exists/i.test(error.message)) {
    throw new Error(`opening the photo store failed: ${error.message}`);
  }
  for (const name of names) {
    const bytes = readFileSync(new URL(`../data/photos/${name}.jpg`, import.meta.url));
    await Promise.all(
      WIDTHS.map(async (width) => {
        const small = await sharp(bytes)
          .resize({ width, withoutEnlargement: true })
          .jpeg({ quality: 78, mozjpeg: true })
          .toBuffer();
        await check(
          `the photo ${name}`,
          db.storage.from(BUCKET).upload(`samples/photos/${name}-${width}.jpg`, small, {
            contentType: 'image/jpeg',
            upsert: true,
          }),
        );
      }),
    );
  }
}

async function main() {
  const target = localTarget();
  console.log(`Seeding the LOCAL database at ${target.url}`);
  const db = createClient<Database>(target.url, target.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const places = readJson<Insert<'places'>[]>('data/places.json');
  const tags = readJson<Insert<'tags'>[]>('data/tags.json');
  const events = readJson<Insert<'calendar_events'>[]>('data/calendar-events.json');
  const samples = readJson<SampleListing[]>('data/sample-listings.json');
  const pictures = readJson<SamplePhotos>('data/sample-photos.json');

  // Reference data. Parents and children go in one statement, so their order doesn't matter.
  await check('places', db.from('places').upsert(places, { onConflict: 'slug' }));
  await check('tags', db.from('tags').upsert(tags, { onConflict: 'slug' }));
  await check('holidays', db.from('calendar_events').upsert(events, { onConflict: 'slug,year' }));
  console.log(`  ${places.length} places, ${tags.length} tags, ${events.length} holidays`);

  // People.
  const hostIds: Record<string, string> = {};
  for (const [key, host] of Object.entries(SAMPLE_HOSTS)) {
    hostIds[key] = await ensureUser(db, host.email, host.firstName);
  }
  await check(
    'host roles',
    db.from('user_roles').upsert(
      Object.values(hostIds).map((user_id) => ({ user_id, role: 'host' })),
      { onConflict: 'user_id,role', ignoreDuplicates: true },
    ),
  );
  await ensureUser(db, TEST_GUEST.email, TEST_GUEST.firstName);
  console.log(`  ${Object.keys(SAMPLE_HOSTS).length} sample hosts, 1 test guest`);

  // Sample stays. Local only, so they are always marked as samples.
  const rows = samples.map(({ host_key, private: _private, ...listing }) => {
    const hostId = hostIds[host_key];
    if (!hostId) throw new Error(`${listing.external_ref}: unknown host_key ${host_key}`);
    return { ...listing, host_id: hostId, is_sample: true };
  });
  const saved = await check(
    'sample stays',
    db.from('listings').upsert(rows, { onConflict: 'external_ref' }).select('id, external_ref'),
  );
  if (!saved || saved.length !== samples.length) throw new Error('sample stays were not all saved');
  const idByRef = new Map(saved.map((row) => [row.external_ref, row.id]));
  const idOf = (ref: string) => {
    const id = idByRef.get(ref);
    if (!id) throw new Error(`${ref} was not saved`);
    return id;
  };

  await check(
    'private details',
    db.from('listing_private').upsert(
      samples.map((sample) => ({ listing_id: idOf(sample.external_ref), ...sample.private })),
      { onConflict: 'listing_id' },
    ),
  );
  await uploadPhotos(db, Object.keys(pictures.photos));
  const photoRows = samples.flatMap((sample) => {
    const names = pictures.stays[sample.external_ref];
    if (!names?.length) throw new Error(`${sample.external_ref} has no photos`);
    return names.map((name, position) => {
      const photo = pictures.photos[name];
      if (!photo) throw new Error(`${sample.external_ref}: unknown photo ${name}`);
      const alt = `${photo.alt}. Sample photo, not a real stay.`;
      return {
        listing_id: idOf(sample.external_ref),
        position,
        path: `samples/photos/${name}.jpg`,
        alt,
      };
    });
  });
  await check(
    'photos',
    db.from('listing_photos').upsert(photoRows, { onConflict: 'listing_id,position' }),
  );
  // A stay that now has fewer photos keeps no old ones at the end.
  for (const sample of samples) {
    await check(
      'old photos',
      db
        .from('listing_photos')
        .delete()
        .eq('listing_id', idOf(sample.external_ref))
        .gte('position', pictures.stays[sample.external_ref]!.length),
    );
  }
  console.log(`  ${photoRows.length} photos on the sample stays`);
  await check(
    'sample setting',
    db.from('app_settings').update({ allow_sample_listings: true }).eq('id', true),
  );
  console.log(`  ${samples.length} sample stays, with sample stays turned on`);
  console.log('Done.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
