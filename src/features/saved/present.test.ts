import { listErrorWords, savedWords, toSavedCard, type SavedRow } from './present';

const row: SavedRow = {
  created_at: '2026-12-23T10:00:00Z',
  listing: {
    id: 'stay-1',
    title: 'Quiet two-bedroom off Admiralty Way',
    bedrooms: 2,
    max_guests: 4,
    nightly_price_kobo: 13_500_000,
    is_sample: false,
    area: { name: 'Lekki Phase 1' },
  },
};

describe('toSavedCard', () => {
  it('shows the area, rooms and the nightly price, and is saved', () => {
    expect(toSavedCard(row)).toEqual({
      id: 'stay-1',
      title: 'Quiet two-bedroom off Admiralty Way',
      details: 'Lekki Phase 1. 2 bedrooms, sleeps 4',
      photos: [{ uri: null }],
      price: '₦135,000',
      priceCaption: 'a night',
      saved: true,
      sample: false,
    });
  });

  it('says studio and one bedroom plainly', () => {
    expect(
      toSavedCard({ ...row, listing: { ...row.listing!, bedrooms: 0, max_guests: 1 } })?.details,
    ).toBe('Lekki Phase 1. Studio, sleeps 1');
    expect(toSavedCard({ ...row, listing: { ...row.listing!, bedrooms: 1 } })?.details).toBe(
      'Lekki Phase 1. 1 bedroom, sleeps 4',
    );
  });

  it('leaves out the area when it is unknown', () => {
    expect(toSavedCard({ ...row, listing: { ...row.listing!, area: null } })?.details).toBe(
      '2 bedrooms, sleeps 4',
    );
  });

  it('marks sample stays', () => {
    expect(toSavedCard({ ...row, listing: { ...row.listing!, is_sample: true } })?.sample).toBe(
      true,
    );
  });

  it('drops a stay the guest can no longer see (paused, or a hidden sample)', () => {
    expect(toSavedCard({ ...row, listing: null })).toBeNull();
  });
});

describe('wording', () => {
  it('says what happened and what to do, never "Oops", "Sorry" or "!"', () => {
    const all = [
      ...['offline', 'not_available', 'unavailable'].flatMap((c) => [
        savedWords(c, true),
        savedWords(c, false),
      ]),
      ...['offline', 'unavailable'].flatMap((c) => Object.values(listErrorWords(c))),
    ];
    for (const words of all) expect(words).not.toMatch(/oops|sorry|!/i);
    expect(savedWords('unavailable', false)).toMatch(/^Removing/);
  });
});
