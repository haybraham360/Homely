import {
  checkTarget,
  parseCsv,
  readNaira,
  readPhone,
  readStays,
  TEMPLATE,
  type Known,
} from './stays-file.ts';

const known: Known = {
  today: '2026-12-24',
  propertyTypes: ['apartment'],
  tags: new Set(['pool', 'wifi', 'generator', 'power_24_7', 'inverter_solar']),
  areas: new Map([['ikoyi', { lat: 6.4549, lng: 3.4346, radius_km: 4 }]]),
  hosts: new Map([['host@example.com', 'host-1']]),
};
const good: Record<string, string> = {
  external_ref: 'ikoyi-001',
  host_email: 'Host@example.com',
  title: 'Bright flat, near the club',
  description: 'A calm flat on a side street.\nTwo rooms with a "study" and a full kitchen.',
  property_type: 'apartment',
  area_slug: 'ikoyi',
  max_guests: '4',
  bedrooms: '2',
  beds: '2',
  bathrooms: '2',
  nightly_price_naira: '135,000',
  cleaning_fee_naira: '',
  min_nights: '',
  max_nights: '',
  power: 'generator; inverter_solar',
  tags: 'wifi; pool',
  pets_allowed: 'no',
  events_allowed: 'No',
  smoking_allowed: 'no',
  check_in_time: '',
  check_out_time: '9:30',
  address: '12 Secret Close, Ikoyi',
  exact_lat: '6.45123',
  exact_lng: '3.43123',
  access_instructions: 'Ask for Musa',
  contact_phone: '8031234567',
  proof_of_permission: 'Tenancy agreement seen',
  consent_date: '2026-12-01',
  checked_by: 'Ope',
};
for (let i = 1; i <= 5; i++) {
  good[`photo_${i}`] = `${i}.jpg`;
  good[`photo_${i}_words`] = `Room number ${i}`;
}
const file = (...rows: Record<string, string>[]) => {
  const names = TEMPLATE.split(',');
  const quote = (v = '') => `"${v.replaceAll('"', '""')}"`;
  return [TEMPLATE, ...rows.map((r) => names.map((n) => quote(r[n])).join(','))].join('\r\n');
};
const problemsOf = (over: Record<string, string>) =>
  readStays(file({ ...good, ...over }), known).problems.map((p) => p.message);

it('reads quotes, commas and new lines inside a cell', () => {
  expect(parseCsv('\uFEFFa,b\r\n"1, ""x""\n2",3\n\n')).toEqual([
    ['a', 'b'],
    ['1, "x"\n2', '3'],
  ]);
  expect(() => parseCsv('a\n"open')).toThrow(/never closed/);
});

it('a good row becomes a stay, with money in kobo and the phone in full', () => {
  const { stays, problems } = readStays(file(good), known);
  expect(problems).toEqual([]);
  expect(stays[0]!.photos).toHaveLength(5);
  expect(stays[0]!.stay).toMatchObject({
    host_id: 'host-1',
    nightly_price_kobo: 13_500_000,
    cleaning_fee_kobo: 0,
    max_nights: 28,
    tags: ['generator', 'inverter_solar', 'pool', 'wifi'],
    check_in_time: '14:00',
    check_out_time: '09:30',
    contact_phone: '+2348031234567',
    pets_allowed: false,
  });
});

it.each([
  ['photos', { photo_5: '', photo_5_words: '' }, /at least 5 photos/],
  ['photo words', { photo_2_words: '' }, /photo_2_words/],
  ['address', { address: '' }, /address is missing/],
  ['host', { host_email: 'nobody@example.com' }, /no account with the host role/],
  ['consent date', { consent_date: '' }, /consent_date is missing/],
  ['proof', { proof_of_permission: '' }, /proof_of_permission is missing/],
  ['who checked it', { checked_by: '' }, /checked_by is missing/],
  ['phone', { contact_phone: '' }, /contact_phone is missing/],
  ['price', { nightly_price_naira: '135000.50' }, /whole naira/],
  ['power', { power: '' }, /power must be/],
  ['house rules', { pets_allowed: '' }, /yes or no/],
])('refuses a row without its %s', (_what, over, words) => {
  expect(problemsOf(over)).toEqual(expect.arrayContaining([expect.stringMatching(words)]));
});

it('refuses mistakes that would show guests something wrong', () => {
  expect(problemsOf({ exact_lat: '3.43123', exact_lng: '6.45123' })).toEqual([
    expect.stringMatching(/swapped/),
  ]);
  expect(problemsOf({ consent_date: '2027-01-01' })).toEqual([expect.stringMatching(/future/)]);
  expect(problemsOf({ consent_date: '2026-02-31' })).toEqual([expect.stringMatching(/not like/)]);
  expect(problemsOf({ check_out_time: '13:00' })).toEqual([
    expect.stringMatching(/12:00 at the latest/),
  ]);
  expect(problemsOf({ tags: 'jacuzi' })).toEqual([expect.stringMatching(/not a tag/)]);
  expect(problemsOf({ photo_1: '../../.env' })).toContainEqual(
    expect.stringMatching(/file name only/),
  );
  expect(readStays(file(good, good), known).problems[0]).toMatchObject({
    row: 3,
    message: expect.stringMatching(/row 2/),
  });
});

it('a file without its first row says so, and repeats nothing from it', () => {
  const { problems } = readStays(file(good).split('\r\n').slice(1).join('\r\n'), known);
  expect(problems.map((p) => p.message)).toEqual([expect.stringMatching(/first row must be/)]);
  const extra = readStays(
    file(good).replace('external_ref', 'external_ref,12 Secret Close'),
    known,
  );
  expect(extra.problems.map((p) => p.message)).toEqual(["column 2 has a heading we don't know"]);
});

it('never repeats an address, phone or location in a problem', () => {
  const said = problemsOf({
    address: 'x9 Close',
    contact_phone: '12345',
    exact_lat: '9.99999',
    title: '',
  }).join(' ');
  expect(said).not.toMatch(/x9|12345|9\.99999/);
});

it('phones and prices', () => {
  expect(['0803 123 4567', '+234 803 123 4567', '2348031234567'].map(readPhone)).toEqual(
    Array(3).fill('+2348031234567'),
  );
  expect(['', '0803', 'call me'].map(readPhone)).toEqual([null, null, null]);
  expect(['₦85,000', '85000', '85.5', '-5', '8,50'].map(readNaira)).toEqual([
    8_500_000,
    8_500_000,
    null,
    null,
    null,
  ]);
});

it('a hosted database is written to only when it is named', () => {
  expect(checkTarget('http://127.0.0.1:54321', undefined)).toBe('local');
  expect(() => checkTarget('https://abcdef.supabase.co', undefined)).toThrow(
    /hosted project "abcdef"/,
  );
  expect(() => checkTarget('https://abcdef.supabase.co', 'other')).toThrow();
  expect(checkTarget('https://abcdef.supabase.co', 'abcdef')).toBe('hosted');
  expect(() => checkTarget('https://evil.example', 'evil')).toThrow();
});
