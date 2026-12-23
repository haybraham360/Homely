import { countLine, errorWords, fieldOf, noticeLines, toPieces, toStayCard } from './present';
import { filters, listing, response } from './test-data';

describe('toPieces', () => {
  it('turns tappable parts into pieces with a label, and keeps keys unique', () => {
    const pieces = toPieces([
      { text: 'Stays', field: null },
      { text: ' in ', field: null },
      { text: 'Lekki', field: 'place' },
      { text: ', not in ', field: null },
      { text: 'Ajah', field: 'place' },
      { text: ', ', field: null },
      { text: 'under ₦150,000 a night', field: 'price' },
    ]);
    expect(pieces[2]).toEqual({ kind: 'part', key: 'place', text: 'Lekki', label: 'Place' });
    expect(pieces[4]).toEqual({ kind: 'part', key: 'place:4', text: 'Ajah', label: 'Place' });
    expect(pieces[6]).toEqual({
      kind: 'part',
      key: 'price',
      text: 'under ₦150,000 a night',
      label: 'Price',
    });
    expect(fieldOf('place:4')).toBe('place');
    expect(fieldOf('price')).toBe('price');
  });
});

describe('noticeLines', () => {
  it('says what was loosened in one sentence, as docs/06 words it', () => {
    const lines = noticeLines(
      response({ loosened: ['Left out a swimming pool', 'Raised the price limit to ₦180,000'] }),
    );
    expect(lines).toEqual([
      'Nothing matched exactly, so we left out a swimming pool and raised the price limit to ₦180,000.',
    ]);
  });

  it('adds the simple-search line, then the server notes', () => {
    const lines = noticeLines(
      response({ used_fallback: true, notes: ['We searched for 2 nights.'] }),
    );
    expect(lines).toEqual([
      'We kept this search simple. Tap any part to correct it.',
      'We searched for 2 nights.',
    ]);
  });

  it('has nothing to say for a plain search', () => {
    expect(noticeLines(response())).toEqual([]);
  });
});

describe('countLine', () => {
  it('names the count and the order', () => {
    expect(countLine(3, 'relevance')).toBe('3 stays, best match first');
    expect(countLine(1, 'price_low')).toBe('1 stay, lowest price first');
    expect(countLine(12, 'price_high')).toBe('12 stays, highest price first');
  });
});

describe('toStayCard', () => {
  it('shows the full total with dates, from the database, never worked out here', () => {
    const card = toStayCard(
      listing({ total_kobo: 31_350_000 }),
      filters({ check_in: '2026-12-25', check_out: '2026-12-27', amenities: ['pool'], guests: 4 }),
    );
    expect(card.price).toBe('₦313,500');
    expect(card.priceCaption).toBe('for 2 nights, all fees included');
    expect(card.details).toBe('Lekki Phase 1. Swimming pool, sleeps 4');
  });

  it('shows the nightly price without dates', () => {
    const card = toStayCard(listing(), filters());
    expect([card.price, card.priceCaption]).toEqual(['₦135,000', 'a night']);
    expect(card.details).toBe('Lekki Phase 1. 2 bedrooms, sleeps 4');
  });

  it('says "total" in home rows', () => {
    const card = toStayCard(
      listing({ total_kobo: 31_350_000 }),
      filters({ check_in: '2026-12-25', check_out: '2026-12-27' }),
      'compact',
    );
    expect([card.details, card.price, card.priceCaption]).toEqual([
      '2 bedrooms, 24-hour power',
      '₦313,500',
      'total',
    ]);
  });

  it('marks sample stays and uses the plain placeholder photo', () => {
    const card = toStayCard(listing(), filters());
    expect(card.sample).toBe(true);
    expect(card.photos).toEqual([{ uri: null }]);
    expect(toStayCard(listing({ photo_path: null }), filters()).sample).toBe(false);
  });

  it('names a studio as a studio', () => {
    expect(
      toStayCard(listing({ bedrooms: 0, property_type: 'studio' }), filters(), 'compact').details,
    ).toBe('Studio, 24-hour power');
  });
});

describe('errorWords', () => {
  it('has words for every error, and never the server’s own', () => {
    expect(errorWords('offline').message).toBe("You're offline. We'll load this when you're back.");
    for (const code of ['offline', 'rate_limited', 'invalid_request', 'unavailable'] as const) {
      const words = errorWords(code);
      expect(words.title.length).toBeGreaterThan(0);
      expect(words.message).not.toMatch(/sorry|oops|!/i);
    }
  });
});
