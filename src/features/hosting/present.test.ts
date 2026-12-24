import { chosenNights, guestWords, moneyWords, nightsIn, upcoming, whenWords } from './present';
import { booking } from './test-data';

const today = '2026-12-24';

it('upcoming is paid bookings not over yet, soonest first', () => {
  const ids = upcoming(
    [
      booking({ id: 'later', check_in: '2027-02-01', check_out: '2027-02-03' }),
      booking({ id: 'now', check_in: '2026-12-22', check_out: today }),
      booking({ id: 'old', check_in: '2026-12-20', check_out: '2026-12-22' }),
      booking({ id: 'gone', status: 'cancelled' }),
    ],
    today,
  ).map((b) => b.id);
  expect(ids).toEqual(['now', 'later']);
});

it('says who and when, in plain words', () => {
  expect(guestWords(booking())).toBe('Ada, 2 guests');
  expect(guestWords(booking({ guest_first_name: null, guests: 1 }))).toBe('Guest, 1 guest');
  expect(whenWords(booking({ check_in: today, check_out: '2026-12-27' }), today)).toBe(
    '24–27 Dec. Arrives today',
  );
  expect(whenWords(booking({ check_in: '2026-12-22', check_out: today }), today)).toMatch(
    /Leaves today/,
  );
  expect(whenWords(booking({ check_in: '2026-12-25', check_out: '2026-12-27' }), today)).toMatch(
    /tomorrow/,
  );
  expect(whenWords(booking({ status: 'cancelled', check_in: today }), today)).not.toMatch(
    /Arrives/,
  );
});

it('says what is due and what was paid, on the day in Lagos', () => {
  expect(moneyWords(booking(), today)).toBe('₦110,000 to be paid after check-in');
  expect(moneyWords(booking({ check_in: today }), today)).toBe('₦110,000 to be paid');
  expect(
    moneyWords(booking({ payout_status: 'paid', payout_paid_at: '2026-12-22T23:30:00Z' }), today),
  ).toBe('₦110,000 paid on 23 Dec');
  expect(
    moneyWords(booking({ status: 'cancelled', payout_status: 'withheld' }), today),
  ).not.toMatch(/₦/);
  expect(moneyWords(booking({ status: 'completed', payout_status: 'withheld' }), today)).toMatch(
    /^On hold/,
  );
});

it('reads blocked nights, only those on the calendar', () => {
  expect(nightsIn('[2026-12-20,2026-12-26)', today, '2027-12-24')).toEqual([
    '2026-12-24',
    '2026-12-25',
  ]);
  expect(nightsIn('empty', today, '2027-12-24')).toEqual([]);
  expect(chosenNights('2026-12-24', '2026-12-28', new Set(['2026-12-25']))).toEqual({
    blocked: 1,
    open: 3,
  });
});
