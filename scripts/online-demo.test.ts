import { readFileSync } from 'node:fs';

import {
  functionSettings,
  isMarkedDemo,
  pickKeys,
  pickProject,
  tableNames,
  vaultSql,
  webAddress,
  whyNot,
} from './online-demo';

const REF = 'abcdefghijklmnopqrst';
const OTHER = 'zyxwvutsrqponmlkjihg';

it('finds the project by name or id, and never guesses', () => {
  const list = [
    { id: REF, name: 'homely-demo' },
    { id: OTHER, name: 'shop' },
  ];
  expect(pickProject(list, 'homely-demo').ref).toBe(REF);
  expect(pickProject({ projects: [{ ref: REF, name: 'x' }] }, REF).ref).toBe(REF);
  expect(() => pickProject(list, 'homely')).toThrow(/No project is called "homely"/);
  expect(() => pickProject([...list, { id: OTHER, name: 'homely-demo' }], 'homely-demo')).toThrow(
    /Several/,
  );
  expect(() => pickProject({ message: 'no' }, 'x')).toThrow(/could not be read/);
});

it('takes the new keys, and says what to press when they are missing', () => {
  const answer = [
    { api_key: 'eyJold' },
    { api_key: 'sb_publishable_a-1' },
    { api_key: 'sb_secret_b_2' },
  ];
  expect(pickKeys(answer)).toEqual({ publishable: 'sb_publishable_a-1', secret: 'sb_secret_b_2' });
  expect(() => pickKeys([{ api_key: 'eyJold' }])).toThrow(/Create new API keys/);
  // Hidden keys end in dots or stars.
  expect(() => pickKeys([{ a: 'sb_publishable_a' }, { a: 'sb_secret_b···' }])).toThrow(
    /secret key/,
  );
});

it('wants a plain https address for the web version', () => {
  expect(webAddress('https://homely.vercel.app/')).toBe('https://homely.vercel.app');
  for (const bad of [undefined, 'homely', 'http://homely.vercel.app', 'https://a.test/b']) {
    expect(() => webAddress(bad)).toThrow(/--web/);
  }
});

it('reads the tables, and knows an empty project from an answer it cannot read', () => {
  expect(tableNames({ swagger: '2.0', paths: {}, definitions: { orders: {} } })).toEqual([
    'orders',
  ]);
  // Supabase leaves the list out when there are no tables.
  expect(tableNames({ swagger: '2.0', paths: { '/': {} } })).toEqual([]);
  // Something is there, so a missing list isn't an empty project.
  expect(() => tableNames({ swagger: '2.0', paths: { '/': {}, '/orders': {} } })).toThrow(/read/);
  expect(() => tableNames({ message: 'no' })).toThrow(/read/);
  expect(() => tableNames(null)).toThrow(/read/);
});

it('loads only into an empty project or the demo itself', () => {
  const empty = { tables: [], people: 0, realStays: 0, markedDemo: false };
  const homely = { ...empty, tables: ['listings', 'app_settings'], people: 9 };
  expect(whyNot(empty)).toBeNull();
  expect(whyNot({ ...homely, markedDemo: true })).toBeNull();
  expect(whyNot({ ...empty, tables: ['orders'] })).toMatch(/something else/);
  expect(whyNot({ ...empty, people: 2 })).toMatch(/something else/);
  expect(whyNot({ ...homely, markedDemo: true, realStays: 1 })).toMatch(/aren't samples/);
  // A real Homely project before its first stays are loaded.
  expect(whyNot(homely)).toMatch(/not the demo/);
});

it('knows the demo by the setting only this command makes', () => {
  expect(isMarkedDemo([{ name: 'DEMO_PAYMENTS', value: 'a1b2' }])).toBe(true);
  expect(isMarkedDemo([{ name: 'PAYSTACK_SECRET_KEY', value: 'a1b2' }])).toBe(false);
  expect(isMarkedDemo([])).toBe(false);
});

it('never turns live payments on, and writes only plain values to the vault', () => {
  const settings = functionSettings('https://a.test', 'j', 's');
  expect(settings).toMatch(/DEMO_PAYMENTS=true/);
  expect(settings).not.toMatch(/ALLOW_LIVE_PAYMENTS/);
  expect(vaultSql(REF, 'a'.repeat(64))).toContain(`https://${REF}.supabase.co/functions/v1/jobs`);
  expect(() => vaultSql(REF, "'; drop table x; --")).toThrow(/odd value/);
});

it('the website may only run its own scripts, and nobody may put it in a frame', () => {
  const { headers, rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const policy: string = headers[0].headers[0].value;
  expect(policy).toContain("script-src 'self';");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(rewrites).toEqual([{ source: '/(.*)', destination: '/index.html' }]);
});
