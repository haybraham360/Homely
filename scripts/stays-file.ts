// Reading the stays spreadsheet (docs/12). No network and no files here, so it can be tested.
// Problems name the row and the column, and never repeat an address, phone or location.

/** Rows of a CSV file as Excel and Google Sheets save them: quotes, commas and new lines inside. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('A quote is opened and never closed. Save the file as CSV again.');
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

export const MAX_PHOTOS = 20;
export const MIN_PHOTOS = 5;
const COLUMNS = [
  'external_ref',
  'host_email',
  'title',
  'description',
  'property_type',
  'area_slug',
  'max_guests',
  'bedrooms',
  'beds',
  'bathrooms',
  'nightly_price_naira',
  'cleaning_fee_naira',
  'min_nights',
  'max_nights',
  'power',
  'tags',
  'pets_allowed',
  'events_allowed',
  'smoking_allowed',
  'check_in_time',
  'check_out_time',
  'address',
  'exact_lat',
  'exact_lng',
  'access_instructions',
  'contact_phone',
  'proof_of_permission',
  'consent_date',
  'checked_by',
] as const;
type Column = (typeof COLUMNS)[number];
const PHOTO_COLUMN = /^photo_([1-9]\d?)(_words)?$/;
/** Said in words by the host. Only "grid_only" isn't a tag guests can search for. */
const POWER = ['power_24_7', 'generator', 'inverter_solar', 'grid_only'];

/** The file's first line, for `--template`. */
export const TEMPLATE = [
  ...COLUMNS,
  ...Array.from({ length: 8 }, (_, i) => [`photo_${i + 1}`, `photo_${i + 1}_words`]).flat(),
].join(',');

export type Known = {
  today: string;
  propertyTypes: readonly string[];
  tags: ReadonlySet<string>;
  areas: ReadonlyMap<string, { lat: number; lng: number; radius_km: number }>;
  /** Email in lower case → account id, only people with the host role. */
  hosts: ReadonlyMap<string, string>;
};

export type StayRow = {
  row: number;
  ref: string;
  /** What import_listing() takes, all but the photos. */
  stay: Record<string, unknown>;
  photos: { file: string; alt: string }[];
};
export type Problem = { row: number; ref: string; message: string };

function kmBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  return Math.hypot(bLat - aLat, x) * 111.32;
}

/** 0803 123 4567, 803 123 4567 (Excel drops the 0) and +234 803 123 4567 → +2348031234567. */
export function readPhone(value: string): string | null {
  const digits = value.replace(/[\s()-]/g, '');
  const local = /^(?:\+?234|0)?([789]\d{9})$/.exec(digits);
  if (local) return `+234${local[1]}`;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** Whole naira to kobo, by adding two digits: money never becomes a fraction. */
export function readNaira(value: string): number | null {
  const plain = value.replace(/^₦\s*/, '');
  if (!/^(\d{1,9}|\d{1,3}(,\d{3}){1,2})$/.test(plain)) return null;
  return Number(`${plain.replaceAll(',', '')}00`);
}

function isDate(value: string): boolean {
  const at = new Date(`${value}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(at.getTime()) &&
    at.toISOString().startsWith(value)
  );
}

export function readStays(csv: string, known: Known): { stays: StayRow[]; problems: Problem[] } {
  const [head, ...lines] = parseCsv(csv);
  const problems: Problem[] = [];
  const names = (head ?? []).map((h) => h.trim().toLowerCase());
  const missing = COLUMNS.filter((c) => !names.includes(c));
  const say = (message: string) => problems.push({ row: 1, ref: '', message });
  // Never repeats a heading it doesn't know: with the first row missing, those are an address and a phone.
  if (missing.length > COLUMNS.length / 2) {
    say('the first row must be the column names. Get them with --template');
    return { stays: [], problems };
  }
  for (const c of missing) say(`the column "${c}" is missing`);
  names.forEach((n, i) => {
    if (n === '') return;
    const known = (COLUMNS as readonly string[]).includes(n) || PHOTO_COLUMN.test(n);
    if (!known) say(`column ${i + 1} has a heading we don't know`);
    else if (names.indexOf(n) !== i) say(`the column "${n}" is there twice`);
  });
  if (problems.length > 0) return { stays: [], problems };
  if (lines.length === 0) {
    return { stays: [], problems: [{ row: 1, ref: '', message: 'the file has no stays in it' }] };
  }

  const seen = new Map<string, number>();
  const stays = lines.map((line, i): StayRow => {
    const row = i + 2;
    const get = (c: string) => (line[names.indexOf(c)] ?? '').trim();
    const ref = get('external_ref');
    const say = (message: string) => problems.push({ row, ref, message });

    const text = (c: Column, min: number, max: number) => {
      const v = get(c);
      if (v === '') say(`${c} is missing`);
      else if (v.length < min || v.length > max) say(`${c} must be ${min} to ${max} characters`);
      return v;
    };
    const whole = (c: Column, min: number, max: number, otherwise?: number) => {
      const v = get(c);
      if (v === '' && otherwise !== undefined) return otherwise;
      const n = /^\d{1,4}$/.test(v) ? Number(v) : NaN;
      if (!(n >= min && n <= max)) say(`${c} must be a whole number from ${min} to ${max}`);
      return n;
    };
    const naira = (c: Column, least: number) => {
      const kobo = readNaira(get(c));
      if (kobo === null || kobo < least) say(`${c} must be whole naira, such as 85000`);
      return kobo;
    };
    const yes = (c: Column) => {
      const v = get(c).toLowerCase();
      if (v !== 'yes' && v !== 'no') say(`${c} must be yes or no`);
      return v === 'yes';
    };
    const time = (c: Column, otherwise: string) => {
      const v = (get(c) || otherwise).padStart(5, '0');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) say(`${c} must look like 14:00`);
      return v;
    };
    const list = (c: Column) =>
      get(c)
        .split(/[;,|]/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
    const place = (c: Column) => {
      const v = get(c);
      return /^-?\d{1,3}\.\d{4,}$/.test(v) ? Number(v) : NaN;
    };

    if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(ref)) {
      say('external_ref must be 3 to 60 small letters, numbers and dashes');
    }
    const before = seen.get(ref);
    if (before) say(`external_ref is already used in row ${before}`);
    else seen.set(ref, row);

    const email = get('host_email').toLowerCase();
    const host = known.hosts.get(email);
    if (email === '') say('host_email is missing');
    else if (!host) say('host_email has no account with the host role');

    const type = get('property_type').toLowerCase();
    if (!known.propertyTypes.includes(type)) {
      say(`property_type must be one of: ${known.propertyTypes.join(', ')}`);
    }
    const areaSlug = get('area_slug').toLowerCase();
    const area = known.areas.get(areaSlug);
    if (!area) say('area_slug is not an area in data/places.json');

    const power = list('power');
    if (power.length === 0 || power.some((p) => !POWER.includes(p))) {
      say(`power must be one or more of: ${POWER.join('; ')}`);
    } else if (power.includes('grid_only') && power.length > 1) {
      say('power is either grid_only or the others, not both');
    }
    const tags = [...new Set([...power.filter((p) => p !== 'grid_only'), ...list('tags')])].sort();
    for (const t of list('tags')) {
      if (POWER.includes(t)) say(`put "${t}" in the power column, not in tags`);
      else if (!known.tags.has(t)) say(`"${t}" is not a tag in data/tags.json`);
    }

    const lat = place('exact_lat');
    const lng = place('exact_lng');
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      say('exact_lat and exact_lng must be map numbers with at least 4 decimals');
    } else if (area && kmBetween(area.lat, area.lng, lat, lng) > area.radius_km + 5) {
      say('exact_lat and exact_lng are far outside the area. Are they swapped?');
    }
    const phone = readPhone(get('contact_phone'));
    if (!phone) say('contact_phone is missing or not a phone number');
    const consent = get('consent_date');
    if (!isDate(consent)) say('consent_date is missing or not like 2026-12-24');
    else if (consent > known.today) say('consent_date is in the future');
    const minNights = whole('min_nights', 1, 90, 1);
    const maxNights = whole('max_nights', 1, 90, 28);
    if (minNights > maxNights) say('min_nights is more than max_nights');
    const out = time('check_out_time', '11:00');
    if (out > '12:00') say('check_out_time can be 12:00 at the latest');

    const photos: StayRow['photos'] = [];
    for (let n = 1; n <= MAX_PHOTOS; n++) {
      const file = get(`photo_${n}`);
      const alt = get(`photo_${n}_words`);
      if (!file && !alt) continue;
      if (!file) say(`photo_${n} has words but no file name`);
      else if (/[\\/]|^\./.test(file)) say(`photo_${n} must be a file name only`);
      else if (alt.length < 5 || alt.length > 200)
        say(`photo_${n}_words must say what the photo shows`);
      else if (photos.some((p) => p.file === file))
        say(`photo_${n} is the same file as an earlier photo`);
      else photos.push({ file, alt });
    }
    if (photos.length < MIN_PHOTOS) {
      say(`needs at least ${MIN_PHOTOS} photos with words, and has ${photos.length}`);
    }

    return {
      row,
      ref,
      photos,
      stay: {
        external_ref: ref,
        host_id: host,
        title: text('title', 5, 80),
        description: text('description', 40, 2000),
        property_type: type,
        area_slug: areaSlug,
        max_guests: whole('max_guests', 1, 30),
        bedrooms: whole('bedrooms', 0, 15),
        beds: whole('beds', 1, 40),
        bathrooms: whole('bathrooms', 1, 20),
        nightly_price_kobo: naira('nightly_price_naira', 100_000),
        cleaning_fee_kobo: get('cleaning_fee_naira') === '' ? 0 : naira('cleaning_fee_naira', 0),
        min_nights: minNights,
        max_nights: maxNights,
        tags,
        pets_allowed: yes('pets_allowed'),
        events_allowed: yes('events_allowed'),
        smoking_allowed: yes('smoking_allowed'),
        check_in_time: time('check_in_time', '14:00'),
        check_out_time: out,
        address: text('address', 8, 300),
        exact_lat: lat,
        exact_lng: lng,
        access_instructions: get('access_instructions'),
        contact_phone: phone,
        proof_of_permission: text('proof_of_permission', 3, 500),
        consent_date: consent,
        checked_by: text('checked_by', 2, 100),
      },
    };
  });
  problems.sort((a, b) => a.row - b.row);
  return { stays, problems };
}

/** Which database is meant. Anything but the local one must be named in full, on purpose. */
export function checkTarget(url: string, project: string | undefined): 'local' | 'hosted' {
  const { hostname, protocol } = new URL(url);
  if (hostname === '127.0.0.1' || hostname === 'localhost') {
    if (project) throw new Error('--project was given, but this is the local database.');
    return 'local';
  }
  const name = /^([a-z0-9]+)\.supabase\.co$/.exec(hostname)?.[1];
  if (protocol !== 'https:' || !name) throw new Error('That is not a Supabase project address.');
  if (project !== name) {
    throw new Error(
      `This would write to the hosted project "${name}". If you mean it, add --project ${name}`,
    );
  }
  return 'hosted';
}
