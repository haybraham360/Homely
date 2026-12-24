import { trip } from './test-data';
import {
  extraWords,
  canCancel,
  cancelOffer,
  mapsUrl,
  ownHold,
  refundWords,
  tripsIn,
  tripTab,
} from './present';

const TODAY = '2026-12-24';
const NOW = Date.parse('2026-12-24T12:00:00Z');
const tab = (over: Parameters<typeof trip>[0]) => tripTab(trip(over), TODAY, NOW);

describe('which list a booking is in', () => {
  it('a confirmed stay is upcoming until its check-out day has passed', () => {
    expect(tab({ check_in: '2026-12-22', check_out: '2026-12-24' })).toBe('upcoming');
    expect(tab({ check_in: '2026-12-22', check_out: '2026-12-23' })).toBe('past');
    expect(tab({ status: 'completed' })).toBe('past');
  });
  it('a live hold is upcoming, so a guest can get back to paying', () => {
    const held = { status: 'held' as const, paid: false };
    expect(tab({ ...held, hold_expires_at: '2026-12-24T12:05:00Z' })).toBe('upcoming');
    expect(tab({ ...held, hold_expires_at: '2026-12-24T11:59:00Z' })).toBeNull();
  });
  it('holds nobody paid for are not trips; paid ones being refunded are', () => {
    expect(tab({ status: 'expired', paid: false })).toBeNull();
    expect(tab({ status: 'cancelled', paid: false })).toBeNull();
    expect(tab({ status: 'expired', paid: true })).toBe('cancelled');
    expect(tab({ status: 'cancelled', paid: true })).toBe('cancelled');
  });
  it('sorts upcoming soonest first and past latest first', () => {
    const list = ['2027-02-01', '2027-01-01'].map((d) =>
      trip({ id: d, check_in: d, check_out: '2027-03-01' }),
    );
    expect(tripsIn(list, 'upcoming', TODAY, NOW).map((t) => t.id)).toEqual([
      '2027-01-01',
      '2027-02-01',
    ]);
    const past = ['2026-01-01', '2026-02-01'].map((d) =>
      trip({ id: d, check_in: d, status: 'completed' }),
    );
    expect(tripsIn(past, 'past', TODAY, NOW).map((t) => t.id)).toEqual([
      '2026-02-01',
      '2026-01-01',
    ]);
  });
});

describe('refund wording', () => {
  const cancelled = (status: 'requested' | 'processed' | 'failed' | 'needs_attention') =>
    refundWords(trip({ status: 'cancelled', refunds: [{ amount_kobo: 15_675_000, status }] }));
  it('says how the refund is going, with the exact amount', () => {
    expect(cancelled('requested')).toBe(
      "We're refunding ₦156,750. It can take up to 10 business days to reach you.",
    );
    expect(cancelled('processed')).toBe(
      'We refunded ₦156,750. It can take up to 10 business days to reach you.',
    );
  });
  it('never says refunded when it failed or needs an operator', () => {
    for (const s of ['failed', 'needs_attention'] as const) {
      expect(cancelled(s)).toBe(
        "Your refund of ₦156,750 is taking longer than usual. We're sorting it out.",
      );
    }
  });
  it('explains a late payment, and a cancel with no refund', () => {
    expect(
      refundWords(
        trip({ status: 'expired', refunds: [{ amount_kobo: 100, status: 'requested' }] }),
      ),
    ).toMatch(/^We couldn't book these dates by the time your payment arrived\. We're refunding/);
    expect(refundWords(trip({ status: 'cancelled' }))).toBe(
      'There was no refund for this cancellation.',
    );
    expect(refundWords(trip())).toBeNull();
  });
});

describe('cancelling', () => {
  it('is offered until the day before check-in', () => {
    expect(canCancel(trip({ check_in: '2026-12-25' }), TODAY)).toBe(true);
    expect(canCancel(trip({ check_in: TODAY }), TODAY)).toBe(false);
    expect(canCancel(trip({ status: 'cancelled' }), TODAY)).toBe(false);
  });
  it('shows the exact refund: all, part or none', () => {
    expect(cancelOffer(100_000, 100_000).body).toMatch(/all of your ₦1,000 back/);
    expect(cancelOffer(50_000, 100_000)).toEqual({
      body: "If you cancel now, you'll get ₦500 of your ₦1,000 back. It can take up to 10 business days to reach you.",
      button: 'Cancel and get ₦500 back',
    });
    expect(cancelOffer(0, 100_000).button).toBe('Cancel without a refund');
  });
});

it('opens the exact point in Maps, or the address when there is no point', () => {
  const arrival = trip().arrival!;
  expect(mapsUrl(arrival)).toBe('https://www.google.com/maps/search/?api=1&query=6.45%2C3.47');
  expect(mapsUrl({ ...arrival, exact_lat: null })).toContain(
    'query=12%20Admiralty%20Way%2C%20Lekki',
  );
});

it('someone who paid twice is told about the extra apart from any cancellation', () => {
  const extra_refunds = [{ amount_kobo: 31_350_000, status: 'processed' as const }];
  expect(extraWords(trip())).toBeNull();
  expect(extraWords(trip({ extra_refunds }))).toMatch(/returned the extra ₦313,500.*still stands/);
  const cancelled = trip({ status: 'cancelled', extra_refunds });
  expect(refundWords(cancelled)).toBe('There was no refund for this cancellation.');
  expect(extraWords(cancelled)).not.toMatch(/still stands/);
});

describe('dates that are taken by your own unfinished booking', () => {
  const held = trip({ status: 'held', paid: false, hold_expires_at: '2026-12-24T12:10:00Z' });
  const find = (t: typeof held, checkIn = '2027-01-10', checkOut = '2027-01-12') =>
    ownHold([t], 'stay-1', { checkIn, checkOut }, NOW)?.id;

  it('is found while the hold lasts, for the dates it covers', () => {
    expect(find(held)).toBe('trip-1');
    expect(find(held, '2027-01-11', '2027-01-14')).toBe('trip-1');
  });

  it('is not found for other dates, another stay, or once the hold has ended or is booked', () => {
    expect(find(held, '2027-01-12', '2027-01-14')).toBeUndefined();
    expect(find({ ...held, listing_id: 'stay-2' })).toBeUndefined();
    expect(find({ ...held, hold_expires_at: '2026-12-24T12:00:00Z' })).toBeUndefined();
    expect(find({ ...held, status: 'confirmed' })).toBeUndefined();
  });
});
