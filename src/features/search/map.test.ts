import {
  boundsOf,
  canZoomInto,
  DEFAULT_REGION,
  groupPins,
  movedEnough,
  pinPrice,
  regionFor,
  searchThisArea,
} from './map';
import { filters, listing } from './test-data';

describe('regionFor', () => {
  it('fits every stay with some room around it', () => {
    const r = regionFor([
      listing({ public_lat: 6.4, public_lng: 3.4 }),
      listing({ public_lat: 6.6, public_lng: 3.6 }),
    ]);
    expect(r.latitude).toBeCloseTo(6.5);
    expect(r.longitude).toBeCloseTo(3.5);
    expect(r.latitudeDelta).toBeGreaterThan(0.2);
    expect(r.longitudeDelta).toBeGreaterThan(0.2);
  });

  it('never zooms in closer than a neighbourhood', () => {
    const r = regionFor([listing()]);
    expect(r.latitudeDelta).toBeGreaterThanOrEqual(0.03);
    expect(r.latitude).toBe(6.44);
  });

  it('shows Lagos when there are no stays', () => {
    expect(regionFor([])).toEqual(DEFAULT_REGION);
  });
});

describe('boundsOf', () => {
  it('turns the visible region into the bounds filter', () => {
    expect(
      boundsOf({ latitude: 6.5, longitude: 3.4, latitudeDelta: 0.2, longitudeDelta: 0.4 }),
    ).toEqual({
      north: 6.6,
      south: 6.4,
      east: 3.6,
      west: 3.2,
    });
  });
});

describe('boundsOf limits', () => {
  it('stays on the globe when zoomed far out', () => {
    expect(
      boundsOf({ latitude: 0, longitude: 0, latitudeDelta: 400, longitudeDelta: 500 }),
    ).toEqual({
      north: 90,
      south: -90,
      east: 180,
      west: -180,
    });
  });
});

describe('searchThisArea', () => {
  it('sets the bounds and clears the place, keeping everything else', () => {
    const before = filters({
      place_slugs: ['lekki'],
      near_slug: 'landmark-beach-area',
      guests: 2,
      amenities: ['pool'],
    });
    const bounds = { north: 6.6, south: 6.4, east: 3.6, west: 3.2 };
    expect(searchThisArea({ ...before, excluded_place_slugs: ['ajah'] }, bounds)).toEqual({
      ...before,
      place_slugs: [],
      excluded_place_slugs: [],
      near_slug: null,
      bounds,
    });
  });
});

describe('movedEnough', () => {
  const a = { latitude: 6.5, longitude: 3.4, latitudeDelta: 0.2, longitudeDelta: 0.2 };
  it('ignores tiny drags and offers "Search this area" after a real move or zoom', () => {
    expect(movedEnough(a, { ...a, latitude: 6.505 })).toBe(false);
    expect(movedEnough(a, { ...a, latitude: 6.56 })).toBe(true);
    expect(movedEnough(a, { ...a, latitudeDelta: 0.1, longitudeDelta: 0.1 })).toBe(true);
  });
});

describe('pinPrice', () => {
  it('uses the database total when there are dates, else the nightly price', () => {
    expect(pinPrice(listing({ total_kobo: 31_350_000 }))).toBe(31_350_000);
    expect(pinPrice(listing())).toBe(13_500_000);
  });
});

describe('groupPins', () => {
  const region = { latitude: 6.5, longitude: 3.4, latitudeDelta: 0.4, longitudeDelta: 0.4 };

  it('keeps stays apart when they are far apart on screen', () => {
    const groups = groupPins(
      [
        listing({ id: 'a', public_lat: 6.4, public_lng: 3.3 }),
        listing({ id: 'b', public_lat: 6.6, public_lng: 3.5 }),
      ],
      region,
    );
    expect(groups.map((g) => g.ids)).toEqual([['a'], ['b']]);
  });

  it('groups stays that would overlap, in the middle of them', () => {
    const groups = groupPins(
      [
        listing({ id: 'a', public_lat: 6.441, public_lng: 3.471 }),
        listing({ id: 'b', public_lat: 6.443, public_lng: 3.473 }),
        listing({ id: 'c', public_lat: 6.6, public_lng: 3.3 }),
      ],
      region,
    );
    expect(groups.map((g) => g.ids)).toEqual([['a', 'b'], ['c']]);
    expect(groups[0]!.latitude).toBeCloseTo(6.442);
    expect(groups[0]!.longitude).toBeCloseTo(3.472);
  });

  it('separates the same stays once zoomed in', () => {
    const close = {
      latitude: 6.442,
      longitude: 3.472,
      latitudeDelta: 0.005,
      longitudeDelta: 0.005,
    };
    const groups = groupPins(
      [
        listing({ id: 'a', public_lat: 6.441, public_lng: 3.471 }),
        listing({ id: 'b', public_lat: 6.443, public_lng: 3.473 }),
      ],
      close,
    );
    expect(groups).toHaveLength(2);
  });
});

describe('groupPins with a chosen stay', () => {
  const region = { latitude: 6.5, longitude: 3.4, latitudeDelta: 0.4, longitudeDelta: 0.4 };
  it('never hides the chosen stay inside a group', () => {
    const groups = groupPins(
      [
        listing({ id: 'a', public_lat: 6.441, public_lng: 3.471 }),
        listing({ id: 'b', public_lat: 6.443, public_lng: 3.473 }),
        listing({ id: 'c', public_lat: 6.442, public_lng: 3.472 }),
      ],
      region,
      'b',
    );
    expect(groups.map((g) => g.ids)).toEqual([['a', 'c'], ['b']]);
  });
});

describe('canZoomInto', () => {
  it('stops zooming in at street level', () => {
    expect(
      canZoomInto({ latitude: 6.5, longitude: 3.4, latitudeDelta: 0.1, longitudeDelta: 0.1 }),
    ).toBe(true);
    expect(
      canZoomInto({ latitude: 6.5, longitude: 3.4, latitudeDelta: 0.004, longitudeDelta: 0.004 }),
    ).toBe(false);
  });
});
