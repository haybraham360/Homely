import { EMPTY_FILTERS, withFilters } from '@/features/search/filters';

import {
  bookingBar,
  calendarWords,
  chosenDatesLine,
  datesTaken,
  factsLine,
  houseRules,
  matchesSearch,
  noPowerLine,
  orderFeatures,
  quoteNote,
  refundCutoffs,
  refundLines,
  TAKEN_NOTE,
  whereLine,
  type StayFacts,
} from './present';

const TODAY = '2026-12-23';

const LABELS: Record<string, string> = {
  power_24_7: '24-hour power',
  generator: 'Generator',
  wifi: 'Wi-Fi',
  air_conditioning: 'Air conditioning',
  pool: 'Swimming pool',
  kitchen: 'Kitchen',
  parking: 'Parking',
  security: '24-hour security',
  gated_estate: 'Gated estate',
  smart_tv: 'Smart TV',
  quiet: 'Quiet',
  family_friendly: 'Good for families',
};

const AMENITY_SLUGS = new Set(
  Object.keys(LABELS).filter((s) => s !== 'quiet' && s !== 'family_friendly'),
);

function stay(over: Partial<StayFacts> = {}): StayFacts {
  return {
    property_type: 'apartment',
    max_guests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: 2,
    tags: [
      'wifi',
      'pool',
      'kitchen',
      'security',
      'power_24_7',
      'parking',
      'quiet',
      'family_friendly',
    ],
    nightly_price_kobo: 13_500_000,
    pets_allowed: false,
    events_allowed: false,
    smoking_allowed: false,
    check_in_time: '14:00:00',
    check_out_time: '11:30:00',
    min_nights: 1,
    max_nights: 28,
    ...over,
  };
}

const RULES = { full_refund_days: 5, partial_refund_days: 2, partial_refund_bps: 5000 };

describe('factsLine', () => {
  it('lists guests and rooms, with singulars', () => {
    expect(factsLine(stay())).toBe('4 guests · 2 bedrooms · 2 beds · 2 bathrooms');
    expect(factsLine(stay({ max_guests: 1, bedrooms: 1, beds: 1, bathrooms: 1 }))).toBe(
      '1 guest · 1 bedroom · 1 bed · 1 bathroom',
    );
  });

  it('calls a stay with no bedroom a studio', () => {
    expect(factsLine(stay({ bedrooms: 0 }))).toBe('4 guests · Studio · 2 beds · 2 bathrooms');
  });
});

describe('matchesSearch', () => {
  const ctx = { placeName: null, available: null, totalKobo: null, labels: LABELS, today: TODAY };

  it('is empty with no search', () => {
    expect(matchesSearch(stay(), null, ctx)).toEqual([]);
    expect(matchesSearch(stay(), EMPTY_FILTERS, ctx)).toEqual([]);
  });

  it('gives only facts that match what was asked', () => {
    const filters = withFilters({
      place_slugs: ['lekki'],
      guests: 3,
      bedrooms_min: 2,
      property_types: ['apartment', 'house'],
      amenities: ['pool', 'power_24_7', 'gym'],
      vibes: ['quiet', 'romantic'],
    });
    expect(matchesSearch(stay(), filters, { ...ctx, placeName: 'Lekki Phase 1' })).toEqual([
      'In Lekki Phase 1',
      'Room for 3 guests',
      '2 bedrooms',
      'Apartment',
      '24-hour power',
      'Swimming pool',
      'Quiet',
    ]);
  });

  it('leaves out a place the stay is not in, and dates that are not free', () => {
    const filters = withFilters({
      place_slugs: ['ikoyi'],
      check_in: '2026-12-25',
      check_out: '2026-12-27',
    });
    expect(matchesSearch(stay(), filters, { ...ctx, available: false })).toEqual([]);
  });

  it('says the dates are free and the total is within the limit', () => {
    const filters = withFilters({
      check_in: '2026-12-25',
      check_out: '2026-12-27',
      nightly_max_kobo: 15_000_000,
      total_max_kobo: 32_000_000,
    });
    expect(
      matchesSearch(stay(), filters, { ...ctx, available: true, totalKobo: 31_350_000 }),
    ).toEqual([
      'Free 25–27 Dec',
      '₦135,000 a night, within your budget',
      '₦313,500 in total, within your budget',
    ]);
  });

  it('drops a price outside the limits', () => {
    const filters = withFilters({ nightly_max_kobo: 10_000_000, total_max_kobo: 20_000_000 });
    expect(matchesSearch(stay(), filters, { ...ctx, totalKobo: 31_350_000 })).toEqual([]);
    expect(matchesSearch(stay(), withFilters({ nightly_min_kobo: 20_000_000 }), ctx)).toEqual([]);
  });

  it('mentions house rules only when they were asked for and allowed', () => {
    const filters = withFilters({ pets: true, events: true, smoking: true });
    expect(matchesSearch(stay(), filters, ctx)).toEqual([]);
    expect(matchesSearch(stay({ pets_allowed: true, events_allowed: true }), filters, ctx)).toEqual(
      ['Pets allowed', 'Celebrations allowed'],
    );
  });
});

describe('orderFeatures', () => {
  it("puts power first, then security, then what was asked for, then the rest in the host's order", () => {
    const tags = [
      'wifi',
      'smart_tv',
      'pool',
      'gated_estate',
      'kitchen',
      'security',
      'generator',
      'power_24_7',
      'quiet',
    ];
    expect(
      orderFeatures(tags, ['kitchen', 'wifi'], LABELS, AMENITY_SLUGS).map((f) => f.slug),
    ).toEqual([
      'power_24_7',
      'generator',
      'security',
      'gated_estate',
      'wifi',
      'kitchen',
      'smart_tv',
      'pool',
    ]);
  });

  it('leaves out vibes and tags without a label', () => {
    expect(orderFeatures(['quiet', 'mystery', 'wifi'], [], LABELS, AMENITY_SLUGS)).toEqual([
      { slug: 'wifi', label: 'Wi-Fi', icon: 'wifi' },
    ]);
  });
});

describe('houseRules', () => {
  it('gives times and what is not allowed', () => {
    expect(houseRules(stay())).toEqual([
      'Check in after 2 pm',
      'Check out by 11:30 am',
      'No pets',
      'No parties or celebrations',
      'No smoking',
    ]);
  });

  it('says what is allowed and the shortest and longest stay', () => {
    expect(
      houseRules(
        stay({
          check_in_time: '12:00:00',
          check_out_time: '00:00:00',
          pets_allowed: true,
          events_allowed: true,
          smoking_allowed: true,
          min_nights: 2,
          max_nights: 7,
        }),
      ),
    ).toEqual([
      'Check in after 12 pm',
      'Check out by 12 am',
      'Pets allowed',
      'Celebrations allowed',
      'Smoking allowed',
      'Stay at least 2 nights',
      'Stay at most 7 nights',
    ]);
  });
});

describe('refundCutoffs', () => {
  // cancel_booking(): days = check_in - today (Lagos); full if days >= 5, half if days >= 2.
  it('gives the last day for each refund, counted like cancel_booking()', () => {
    expect(refundCutoffs('2027-01-10', TODAY, RULES)).toEqual({
      fullBy: '2027-01-05',
      halfBy: '2027-01-08',
    });
  });

  it('includes today when today is the last day', () => {
    expect(refundCutoffs('2026-12-28', TODAY, RULES)).toEqual({
      fullBy: TODAY,
      halfBy: '2026-12-26',
    });
    expect(refundCutoffs('2026-12-25', TODAY, RULES)).toEqual({ fullBy: null, halfBy: TODAY });
  });

  it('gives nothing when check-in is tomorrow or today', () => {
    expect(refundCutoffs('2026-12-24', TODAY, RULES)).toEqual({ fullBy: null, halfBy: null });
    expect(refundCutoffs(TODAY, TODAY, RULES)).toEqual({ fullBy: null, halfBy: null });
  });
});

describe('refundLines', () => {
  it('gives the general rule with no dates', () => {
    expect(refundLines(null, TODAY, RULES)).toEqual([
      'Cancel 5 or more days before check-in for a full refund.',
      'Cancel 2 to 4 days before for half of the total back.',
      'After that, there is no refund.',
    ]);
  });

  it('gives dates for the chosen stay', () => {
    expect(refundLines('2027-01-10', TODAY, RULES)).toEqual([
      'Full refund if you cancel by 5 Jan 2027.',
      'Half of the total back if you cancel by 8 Jan 2027.',
      'After that, there is no refund.',
    ]);
  });

  it('says when the dates are too close for a refund', () => {
    expect(refundLines('2026-12-24', TODAY, RULES)).toEqual([
      'These dates are too close to check-in for a refund if you cancel.',
    ]);
  });

  it('follows other settings', () => {
    const rules = { full_refund_days: 7, partial_refund_days: 3, partial_refund_bps: 2500 };
    expect(refundLines(null, TODAY, rules)).toEqual([
      'Cancel 7 or more days before check-in for a full refund.',
      'Cancel 3 to 6 days before for 25% of the total back.',
      'After that, there is no refund.',
    ]);
    expect(refundLines(null, TODAY, { ...rules, partial_refund_days: 6 })[1]).toBe(
      'Cancel 6 days before for 25% of the total back.',
    );
  });
});

describe('bookingBar', () => {
  it('shows the nightly price and Choose dates with no dates', () => {
    expect(bookingBar(stay(), null, null, TODAY)).toEqual({
      price: '₦135,000',
      caption: 'a night',
      actionLabel: 'Choose dates',
      canBook: false,
    });
  });

  it('shows the total from quote_booking and Book with dates', () => {
    const quote = { nights: 2, total_kobo: 31_350_000 };
    expect(
      bookingBar(stay(), { checkIn: '2026-12-25', checkOut: '2026-12-27' }, quote, TODAY),
    ).toEqual({
      price: '₦313,500',
      caption: '2 nights, all fees included',
      actionLabel: 'Book 25–27 Dec',
      canBook: true,
    });
  });

  it('keeps the nightly price while the quote loads', () => {
    expect(
      bookingBar(stay(), { checkIn: '2026-12-25', checkOut: '2026-12-26' }, null, TODAY),
    ).toEqual({
      price: '₦135,000',
      caption: 'a night',
      actionLabel: 'Book 25–26 Dec',
      canBook: false,
    });
  });
});

describe('quoteNote', () => {
  it('says what to change for each reason quote_booking() refuses', () => {
    expect(quoteNote('invalid_nights', stay({ min_nights: 2, max_nights: 7 }))).toBe(
      'This stay takes 2 to 7 nights. Choose other dates.',
    );
    expect(quoteNote('invalid_nights', stay({ min_nights: 1, max_nights: 28 }))).toBe(
      'This stay takes up to 28 nights. Choose other dates.',
    );
    expect(quoteNote('too_many_guests', stay({ max_guests: 4 }))).toBe(
      'This stay has room for up to 4 guests. Go back and search for fewer guests.',
    );
    expect(quoteNote('invalid_dates', stay())).toBe('Choose dates from today onwards.');
    expect(quoteNote('listing_unavailable', stay())).toBe(
      "This stay isn't taking bookings right now.",
    );
    expect(quoteNote('unavailable', stay())).toBe(
      "We couldn't get the price right now. Try again in a moment.",
    );
  });
});

describe('datesTaken', () => {
  const taken = new Set(['2026-12-26']);
  it('is true when any chosen night is taken', () => {
    expect(datesTaken({ checkIn: '2026-12-25', checkOut: '2026-12-27' }, taken)).toBe(true);
  });
  it('allows checking out on a taken night', () => {
    expect(datesTaken({ checkIn: '2026-12-24', checkOut: '2026-12-26' }, taken)).toBe(false);
  });
});

describe('whereLine', () => {
  it('names the type, the area and the city', () => {
    const chain = [
      { slug: 'lekki-phase-1', name: 'Lekki Phase 1', kind: 'area' as const },
      { slug: 'lekki', name: 'Lekki', kind: 'zone' as const },
      { slug: 'lagos', name: 'Lagos', kind: 'city' as const },
      { slug: 'lagos-state', name: 'Lagos State', kind: 'state' as const },
    ];
    expect(whereLine('apartment', chain)).toBe('Apartment in Lekki Phase 1, Lagos');
    expect(whereLine('hotel_room', chain.slice(2))).toBe('Hotel room in Lagos');
    expect(whereLine('villa', [])).toBe('Villa');
  });
});

describe('noPowerLine', () => {
  it('says so when no backup power is listed', () => {
    expect(noPowerLine(['wifi'])).toBe('No backup power listed');
    expect(noPowerLine(['wifi', 'inverter_solar'])).toBeNull();
  });
});

describe('chosenDatesLine', () => {
  it('gives the dates and nights', () => {
    expect(chosenDatesLine({ checkIn: '2026-12-25', checkOut: '2026-12-27' }, TODAY)).toBe(
      '25–27 Dec · 2 nights',
    );
    expect(chosenDatesLine(null, TODAY)).toBe('No dates chosen yet');
  });
});

it('uses the design wording for dates someone just booked', () => {
  expect(TAKEN_NOTE).toBe('Someone just booked these dates. Pick other dates to continue.');
});

describe('calendarWords', () => {
  const stay = { min_nights: 3, max_nights: 28 };
  it('says the shortest stay, what to tap next, and why it started again', () => {
    expect(calendarWords({}, false, stay, '2026-12-22')).toBe(
      'Crossed-out nights are taken. The shortest stay is 3 nights.',
    );
    expect(calendarWords({ checkIn: '2026-12-27' }, false, stay, '2026-12-22')).toMatch(
      /^Check-in .*27.*\. Now choose check-out\./,
    );
    expect(calendarWords({ checkIn: '2026-12-28' }, true, stay, '2026-12-22')).toMatch(
      /^Those dates can't be booked together, so check-in is now .*28/,
    );
  });
});
