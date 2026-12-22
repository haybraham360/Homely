// docs/04: "The tag lists in search-contract.ts must match the tags table."
// Three places must agree: the contract, data/tags.json (what the seed loads), and the exact
// lists that supabase/tests/database/050_sample_stays.test.sql checks the tags table against.
// Phase 3 moves the contract to supabase/functions/_shared/: update the import then.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import tags from '../../data/tags.json';
import { AMENITIES, VIBES } from '../../docs/reference/search-contract';

const slugsOfKind = (kind: string) =>
  tags
    .filter((tag) => tag.kind === kind)
    .map((tag) => tag.slug)
    .sort();

describe('search contract tag lists', () => {
  it('lists exactly the amenities in the tags table', () => {
    expect([...AMENITIES].sort()).toEqual(slugsOfKind('amenity'));
  });

  it('lists exactly the vibes in the tags table', () => {
    expect([...VIBES].sort()).toEqual(slugsOfKind('vibe'));
  });

  it('matches the exact lists the database test checks the tags table against', () => {
    const sql = readFileSync(
      join(__dirname, '../../supabase/tests/database/050_sample_stays.test.sql'),
      'utf8',
    );
    const listFor = (kind: string) => {
      const match = new RegExp(`kind = '${kind}'\\),\\s*array\\[([^\\]]*)\\]`).exec(sql);
      if (!match?.[1]) throw new Error(`no ${kind} list found in 050_sample_stays.test.sql`);
      return [...match[1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).sort();
    };
    expect(listFor('amenity')).toEqual([...AMENITIES].sort());
    expect(listFor('vibe')).toEqual([...VIBES].sort());
  });

  it('has no tag that is neither an amenity nor a vibe', () => {
    expect(tags.every((tag) => tag.kind === 'amenity' || tag.kind === 'vibe')).toBe(true);
  });
});
