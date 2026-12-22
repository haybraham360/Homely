// docs/04: "The tag lists in search-contract.ts must match the tags table."
// The seed loads data/tags.json into the tags table, and 050_sample_stays.test.sql checks it
// loaded all of them, so comparing the contract with that file covers the table.
// Phase 3 moves the contract to supabase/functions/_shared/: update the import then.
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

  it('has no tag that is neither an amenity nor a vibe', () => {
    expect(tags.every((tag) => tag.kind === 'amenity' || tag.kind === 'vibe')).toBe(true);
  });
});
