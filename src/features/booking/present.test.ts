import {
  bookErrorWords,
  checkPhone,
  holdMinutesLeft,
  payLabel,
  priceLines,
  paymentState,
  statusWords,
  type BookingSnapshot,
} from './present';

const NOW = Date.parse('2026-12-23T10:00:00Z');
const LATER = '2026-12-23T10:12:00Z';
const EARLIER = '2026-12-23T09:59:00Z';

function snap(over: Partial<BookingSnapshot> = {}): BookingSnapshot {
  return {
    status: 'held',
    hold_expires_at: LATER,
    total_kobo: 31_350_000,
    payments: [{ status: 'initialized' }],
    refunds: [],
    ...over,
  };
}

describe('payLabel', () => {
  it('names the amount and Paystack, as docs/06 says', () => {
    expect(payLabel(31_350_000)).toBe('Pay ₦313,500 with Paystack');
    process.env.EXPO_PUBLIC_ONLINE_DEMO = 'true';
    expect(payLabel(31_350_000)).toBe('Pay ₦313,500 (pretend)');
    delete process.env.EXPO_PUBLIC_ONLINE_DEMO;
  });
});

describe('checkPhone', () => {
  it.each([
    ['08031234567', '+2348031234567'],
    ['0803 123 4567', '+2348031234567'],
    ['0803-123-4567', '+2348031234567'],
    ['+234 803 123 4567', '+2348031234567'],
    ['2348031234567', '+2348031234567'],
    ['+447911123456', '+447911123456'],
  ])('accepts %s as %s', (text, value) => {
    expect(checkPhone(text)).toEqual({ ok: true, value });
  });

  it.each([
    '',
    '   ',
    '0803123',
    '080312345678',
    'abc',
    '+0123456789',
    '+1234567890123456',
    '8031234567x',
  ])('refuses %j with a plain reason', (text) => {
    const checked = checkPhone(text);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.error).toMatch(/phone number/i);
  });
});

describe('paymentState', () => {
  it('is confirmed once the booking is confirmed, even with a second payment', () => {
    expect(
      paymentState(snap({ status: 'confirmed', payments: [{ status: 'succeeded' }] }), NOW),
    ).toBe('confirmed');
    expect(
      paymentState(
        snap({ status: 'confirmed', payments: [{ status: 'succeeded' }, { status: 'succeeded' }] }),
        NOW,
      ),
    ).toBe('confirmed');
  });

  it('is waiting while the hold lasts and nothing is paid', () => {
    expect(paymentState(snap(), NOW)).toBe('waiting');
    expect(paymentState(snap({ payments: [] }), NOW)).toBe('waiting');
  });

  it('is refunding when money arrived for a hold that is no longer held', () => {
    expect(
      paymentState(snap({ status: 'expired', payments: [{ status: 'succeeded' }] }), NOW),
    ).toBe('refunding');
    expect(paymentState(snap({ status: 'held', payments: [{ status: 'succeeded' }] }), NOW)).toBe(
      'refunding',
    );
  });

  it('a cancelled booking is its own state, never "refunding in full"', () => {
    expect(
      paymentState(
        snap({
          status: 'cancelled',
          payments: [{ status: 'succeeded' }],
          refunds: [{ amount_kobo: 5 }],
        }),
        NOW,
      ),
    ).toBe('cancelled');
    expect(paymentState(snap({ status: 'cancelled' }), NOW)).toBe('cancelled');
  });

  it('has ended when the hold ran out with nothing received', () => {
    expect(paymentState(snap({ hold_expires_at: EARLIER }), NOW)).toBe('hold_ended');
    expect(paymentState(snap({ status: 'expired' }), NOW)).toBe('hold_ended');
  });

  it('a completed stay counts as confirmed', () => {
    expect(paymentState(snap({ status: 'completed' }), NOW)).toBe('confirmed');
  });
});

describe('holdMinutesLeft', () => {
  it('rounds up, and is never below zero', () => {
    expect(holdMinutesLeft(LATER, NOW)).toBe(12);
    expect(holdMinutesLeft('2026-12-23T10:00:30Z', NOW)).toBe(1);
    expect(holdMinutesLeft(EARLIER, NOW)).toBe(0);
    expect(holdMinutesLeft('not a time', NOW)).toBe(0);
  });
});

describe('statusWords', () => {
  it('uses the design wording while checking', () => {
    expect(
      statusWords('waiting', { totalKobo: 31_350_000, refundKobo: 0, stillChecking: true }).body,
    ).toBe("We're checking your payment. This can take a minute. You can close the app.");
  });

  it('says the payment has not arrived once checking stops', () => {
    const w = statusWords('waiting', {
      totalKobo: 31_350_000,
      refundKobo: 0,
      stillChecking: false,
    });
    expect(w.title).toBe('Not paid yet');
    expect(w.body).toMatch(/safe to leave/);
  });

  it('confirms with the button name from docs/06', () => {
    expect(
      statusWords('confirmed', { totalKobo: 31_350_000, refundKobo: 0, stillChecking: false })
        .title,
    ).toBe('Payment received');
  });

  it('says how much is being refunded', () => {
    expect(
      statusWords('refunding', {
        totalKobo: 31_350_000,
        refundKobo: 31_350_000,
        stillChecking: false,
      }).body,
    ).toBe(
      "We couldn't book these dates by the time your payment arrived. We're refunding ₦313,500 in full.",
    );
  });

  it('falls back to the total when the refund row is not there yet', () => {
    expect(
      statusWords('refunding', { totalKobo: 31_350_000, refundKobo: 0, stillChecking: false }).body,
    ).toMatch(/₦313,500/);
  });

  it('says nothing was charged only when no payment was ever started', () => {
    const none = { totalKobo: 1, refundKobo: 0, stillChecking: false, paymentStarted: false };
    expect(statusWords('hold_ended', none).body).toMatch(/Nothing was charged/);
    const started = statusWords('hold_ended', { ...none, paymentStarted: true }).body;
    expect(started).not.toMatch(/Nothing was charged/);
    expect(started).toMatch(/refund you in full/);
  });

  it('a cancelled booking points to Trips', () => {
    const o = { totalKobo: 1, refundKobo: 0, stillChecking: false };
    expect(statusWords('cancelled', o).title).toBe('Booking cancelled');
  });

  it('never uses words docs/06 rules out', () => {
    for (const state of ['waiting', 'confirmed', 'refunding', 'hold_ended', 'cancelled'] as const) {
      for (const stillChecking of [true, false]) {
        const w = statusWords(state, { totalKobo: 100, refundKobo: 100, stillChecking });
        expect(`${w.title} ${w.body}`).not.toMatch(/oops|sorry|!/i);
      }
    }
  });
});

describe('bookErrorWords', () => {
  it('uses the design wording for a price change and taken dates', () => {
    expect(bookErrorWords('price_changed', 32_000_000)).toBe(
      'The price is now ₦320,000. Check it before you pay.',
    );
    expect(bookErrorWords('dates_unavailable')).toBe(
      'Someone just booked these dates. Pick other dates to continue.',
    );
  });

  it('says nothing was charged when payment could not start', () => {
    expect(bookErrorWords('payment_unavailable')).toMatch(/Nothing was charged/);
  });

  it('has words for every code, without banned words', () => {
    const codes = [
      'dates_unavailable',
      'price_changed',
      'invalid_dates',
      'invalid_nights',
      'too_many_guests',
      'own_listing',
      'listing_unavailable',
      'bookings_paused',
      'payment_unavailable',
      'rate_limited',
      'not_signed_in',
      'offline',
      'phone_not_saved',
    ] as const;
    for (const code of codes) {
      const words = bookErrorWords(code, 100);
      expect(words.length).toBeGreaterThan(10);
      expect(words).not.toMatch(/oops|sorry|!|_/i);
    }
  });
});

describe('priceLines', () => {
  it('lists each part from the quote, leaving out parts that are zero', () => {
    expect(
      priceLines({
        nights: 2,
        nightly_price_kobo: 13_500_000,
        subtotal_kobo: 27_000_000,
        cleaning_fee_kobo: 1_500_000,
        service_fee_kobo: 2_850_000,
        tax_kobo: 0,
      }),
    ).toEqual([
      { label: '₦135,000 × 2 nights', amountKobo: 27_000_000 },
      { label: 'Cleaning fee', amountKobo: 1_500_000 },
      { label: 'Service fee', amountKobo: 2_850_000 },
    ]);
  });

  it('says 1 night', () => {
    expect(
      priceLines({
        nights: 1,
        nightly_price_kobo: 100,
        subtotal_kobo: 100,
        cleaning_fee_kobo: 0,
        service_fee_kobo: 0,
        tax_kobo: 5,
      }),
    ).toEqual([
      { label: '₦1 × 1 night', amountKobo: 100 },
      { label: 'Tax', amountKobo: 5 },
    ]);
  });
});
