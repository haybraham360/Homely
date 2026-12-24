// `npm run import:stays -- --file stays.csv [--photos folder] [--dry-run]`: loads real stays.
//
// - Photos are in <folder>/<external_ref>/, next to the file unless --photos says otherwise.
// - Every row and photo is checked first. If anything is wrong, all of it is listed and nothing
//   is written.
// - New stays arrive as drafts (docs/runbook.md says how to publish). Matched on external_ref,
//   so running it again updates, and the same file twice changes nothing.
// - Writes to the local database unless HOMELY_SUPABASE_URL and HOMELY_SUPABASE_SECRET_KEY are
//   set, and then only with --project <its name>.
// - Never prints an address, phone, location or key.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';

import { Constants, type Database, type Json } from '../src/lib/database.types.ts';
import { todayInLagos } from '../supabase/functions/_shared/dates.ts';
import { checkTarget, readStays, TEMPLATE, type StayRow } from './stays-file.ts';

const BUCKET = 'stay-photos';
/** The app asks for the width that fits (src/lib/photos.ts). */
const WIDTHS = [640, 1600];
const MIN_LONG_SIDE = 1200;

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' },
    photos: { type: 'string' },
    project: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    template: { type: 'boolean', default: false },
  },
});

function target(): { url: string; key: string } {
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

/** The path is made from the photo itself, so the same photo is never uploaded twice. */
async function checkPhoto(folder: string, ref: string, file: string) {
  const full = join(folder, ref, file);
  if (!existsSync(full)) return { problem: `the photo ${ref}/${file} is not in the folder` };
  const bytes = readFileSync(full);
  try {
    const { width = 0, height = 0, format } = await sharp(bytes).metadata();
    if (!['jpeg', 'png', 'webp'].includes(format ?? '')) {
      return { problem: `the photo ${ref}/${file} must be a JPEG, PNG or WebP` };
    }
    if (Math.max(width, height) < MIN_LONG_SIDE) {
      return { problem: `the photo ${ref}/${file} is too small: ${width} by ${height}` };
    }
  } catch {
    return { problem: `the photo ${ref}/${file} can't be opened` };
  }
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 24);
  return { bytes, path: `stays/${ref}/${hash}.jpg` };
}

/** Turned the right way up and made smaller. Sharp leaves out hidden details such as GPS. */
function shrink(bytes: Buffer, width: number): Promise<Buffer> {
  return sharp(bytes)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
}

/** A photo taken off a stay must not stay open to anyone who kept its link. */
async function removeOldPhotos(
  db: SupabaseClient<Database>,
  ref: string,
  files: { path: string }[],
) {
  const folder = `stays/${ref}`;
  const inUse = new Set(
    files.flatMap((f) => WIDTHS.map((w) => f.path.replace('.jpg', `-${w}.jpg`))),
  );
  const { data, error } = await db.storage.from(BUCKET).list(folder, { limit: 1000 });
  const old = (data ?? []).map((f) => `${folder}/${f.name}`).filter((p) => !inUse.has(p));
  const removed = old.length > 0 ? await db.storage.from(BUCKET).remove(old) : null;
  if (error || removed?.error) {
    throw new Error(`${ref}: saved, but its old photos could not be removed. Run it again.`);
  }
}

async function main() {
  if (args.template) return console.log(TEMPLATE);
  if (!args.file)
    throw new Error('Say which file: npm run import:stays -- --file stays.csv --dry-run');
  const { url, key } = target();
  const kind = checkTarget(url, args.project);
  const dry = args['dry-run'];
  console.log(
    `${dry ? 'Checking against' : 'Importing into'} the ${kind === 'local' ? 'LOCAL' : `HOSTED "${args.project}"`} database`,
  );
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [places, tags, roles] = await Promise.all([
    db.from('places').select('slug, lat, lng, radius_km').eq('kind', 'area'),
    db.from('tags').select('slug'),
    db.from('user_roles').select('user_id').eq('role', 'host'),
  ]);
  if (places.error || tags.error || roles.error) throw new Error('The database could not be read.');
  const hosts = new Map<string, string>();
  for (const { user_id } of roles.data) {
    const { data } = await db.auth.admin.getUserById(user_id);
    if (data.user?.email) hosts.set(data.user.email.toLowerCase(), user_id);
  }

  const file = resolve(args.file);
  const { stays, problems } = readStays(readFileSync(file, 'utf8'), {
    today: todayInLagos(),
    propertyTypes: Constants.public.Enums.property_type,
    tags: new Set(tags.data.map((t) => t.slug)),
    areas: new Map(places.data.map((p) => [p.slug, p])),
    hosts,
  });

  const folder = resolve(args.photos ?? join(dirname(file), 'photos'));
  const ready: { s: StayRow; p: Json; files: { bytes: Buffer; path: string }[] }[] = [];
  for (const s of stays) {
    const files: { bytes: Buffer; path: string }[] = [];
    for (const { file: name } of s.photos) {
      const photo = await checkPhoto(folder, s.ref, name);
      if ('problem' in photo) problems.push({ row: s.row, ref: s.ref, message: photo.problem! });
      else files.push({ bytes: photo.bytes!, path: photo.path! });
    }
    const p = { ...s.stay, photos: s.photos.map((f, i) => ({ path: files[i]?.path, alt: f.alt })) };
    ready.push({ s, p: p as Json, files });
  }

  // The database has the last word, and says it before anything is written.
  const results = new Map<string, string>();
  if (problems.length === 0) {
    for (const { s, p } of ready) {
      const { data, error } = await db.rpc('import_listing', { p, p_dry_run: true });
      if (error) problems.push({ row: s.row, ref: s.ref, message: `refused: ${error.message}` });
      else results.set(s.ref, data);
    }
  }
  if (problems.length > 0) {
    for (const { row, ref, message } of problems)
      console.error(`  Row ${row}${ref ? ` (${ref})` : ''}: ${message}`);
    throw new Error(`${problems.length} to fix. Nothing was written.`);
  }

  if (!dry && [...results.values()].some((r) => r !== 'unchanged')) {
    const { error } = await db.storage.createBucket(BUCKET, {
      public: true,
      allowedMimeTypes: ['image/jpeg'],
      fileSizeLimit: '5MB',
    });
    if (error && !/exists/i.test(error.message))
      throw new Error('The photo store could not be opened.');
  }
  for (const { s, p, files } of ready) {
    let result = results.get(s.ref)!;
    if (!dry && result !== 'unchanged') {
      for (const { bytes, path } of files) {
        for (const width of WIDTHS) {
          const { error } = await db.storage
            .from(BUCKET)
            .upload(path.replace('.jpg', `-${width}.jpg`), await shrink(bytes, width), {
              contentType: 'image/jpeg',
              cacheControl: '31536000',
              upsert: true,
            });
          if (error)
            throw new Error(`Row ${s.row} (${s.ref}): a photo could not be saved. Run it again.`);
        }
      }
      const { data, error } = await db.rpc('import_listing', { p });
      if (error) throw new Error(`Row ${s.row} (${s.ref}): refused: ${error.message}`);
      result = data;
    }
    if (!dry) await removeOldPhotos(db, s.ref, files);
    console.log(`  ${s.ref}: ${dry && result !== 'unchanged' ? `would be ${result}` : result}`);
  }
  console.log(
    dry ? 'Nothing was written.' : 'Done. New stays are drafts: see docs/runbook.md to publish.',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'It failed.');
  process.exit(1);
});
