import { clearField, flexibleWindow, nairaToKobo, setPrice, showLabel, unusedFields } from './edit';
import { filters, TODAY } from './test-data';

describe('clearField', () => {
  it('removes only that part', () => {
    const f = filters({
      place_slugs: ['lekki'],
      near_slug: 'eko-convention-centre',
      excluded_place_slugs: ['ajah'],
      bounds: null,
      check_in: '2026-12-25',
      check_out: '2026-12-27',
      nightly_max_kobo: 15_000_000,
      total_max_kobo: null,
      bedrooms_min: 2,
      amenities: ['pool'],
      pets: true,
    });
    expect(clearField(f, 'place')).toMatchObject({
      place_slugs: [],
      near_slug: null,
      excluded_place_slugs: [],
      bedrooms_min: 2,
    });
    expect(clearField(f, 'dates')).toMatchObject({
      check_in: null,
      check_out: null,
      window_from: null,
      nights: null,
    });
    expect(clearField(f, 'price')).toMatchObject({
      nightly_min_kobo: null,
      nightly_max_kobo: null,
      total_max_kobo: null,
    });
    expect(clearField(f, 'rooms')).toMatchObject({
      bedrooms_min: null,
      beds_min: null,
      bathrooms_min: null,
    });
    expect(clearField(f, 'rules')).toMatchObject({ pets: false, events: false, smoking: false });
    expect(clearField(f, 'amenities').amenities).toEqual([]);
  });
});

describe('unusedFields', () => {
  it('lists the parts not in use yet, for "Add"', () => {
    expect(unusedFields(filters({ place_slugs: ['lekki'], guests: 2 }))).toEqual([
      'dates',
      'rooms',
      'type',
      'price',
      'amenities',
      'vibes',
      'rules',
    ]);
  });
});

describe('nairaToKobo', () => {
  it('reads whole naira, with or without commas, as integer kobo', () => {
    expect(nairaToKobo('150,000')).toBe(15_000_000);
    expect(nairaToKobo('₦80000')).toBe(8_000_000);
    expect(nairaToKobo('')).toBeNull();
    expect(nairaToKobo('abc')).toBeNull();
    expect(nairaToKobo('0')).toBeNull();
    expect(nairaToKobo('1000000000')).toBeNull();
  });
});

describe('setPrice', () => {
  it('uses one basis at a time', () => {
    const night = setPrice(
      filters({ total_max_kobo: 40_000_000 }),
      'per_night',
      5_000_000,
      15_000_000,
    );
    expect([night.nightly_min_kobo, night.nightly_max_kobo, night.total_max_kobo]).toEqual([
      5_000_000,
      15_000_000,
      null,
    ]);
    const whole = setPrice(night, 'whole_stay', 5_000_000, 40_000_000);
    expect([whole.nightly_min_kobo, whole.nightly_max_kobo, whole.total_max_kobo]).toEqual([
      null,
      null,
      40_000_000,
    ]);
  });

  it('drops a lowest price above the highest', () => {
    const f = setPrice(filters(), 'per_night', 20_000_000, 15_000_000);
    expect([f.nightly_min_kobo, f.nightly_max_kobo]).toEqual([null, 15_000_000]);
  });
});

describe('flexibleWindow', () => {
  it('covers the month, starting no earlier than today', () => {
    expect(flexibleWindow('2027-01', TODAY)).toEqual({
      window_from: '2027-01-01',
      window_to: '2027-02-01',
    });
    expect(flexibleWindow('2026-12', TODAY)).toEqual({
      window_from: '2026-12-22',
      window_to: '2027-01-01',
    });
  });
});

describe('showLabel', () => {
  it('says how many stays will show', () => {
    expect(showLabel(3)).toBe('Show 3 stays');
    expect(showLabel(1)).toBe('Show 1 stay');
    expect(showLabel(0)).toBe('No stays match');
    expect(showLabel(undefined)).toBe('Show stays');
  });
});
