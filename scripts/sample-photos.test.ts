import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const data = join(__dirname, '../data');
const read = (file: string) => JSON.parse(readFileSync(join(data, file), 'utf8'));
const { photos, stays } = read('sample-photos.json') as {
  photos: Record<string, { alt: string; source: string; license: string }>;
  stays: Record<string, string[]>;
};
const listings = read('sample-listings.json') as { external_ref: string; tags: string[] }[];

it('every photo is here, free to use, and says where it came from', () => {
  expect(readdirSync(join(data, 'photos')).sort()).toEqual(
    Object.keys(photos)
      .map((name) => `${name}.jpg`)
      .sort(),
  );
  for (const photo of Object.values(photos)) {
    expect(photo.license).toBe('CC0');
    expect(photo.source).toMatch(/^https:\/\//);
    expect(photo.alt.length).toBeGreaterThan(5);
  }
});

it('every sample stay has photos, and no two share a cover', () => {
  expect(Object.keys(stays).sort()).toEqual(listings.map((l) => l.external_ref).sort());
  for (const name of Object.values(stays).flat()) {
    expect(existsSync(join(data, 'photos', `${name}.jpg`))).toBe(true);
  }
  const covers = Object.values(stays).map((names) => names[0]);
  expect(new Set(covers).size).toBe(covers.length);
});

it.each([
  ['pool-', 'pool'],
  ['snooker-', 'snooker_games'],
  ['kitchen-', 'kitchen'],
])('a %s photo only shows on a stay with %s', (start, tag) => {
  for (const { external_ref, tags } of listings) {
    if (stays[external_ref]!.some((name) => name.startsWith(start))) {
      expect([external_ref, tags]).toEqual([external_ref, expect.arrayContaining([tag])]);
    }
  }
});
