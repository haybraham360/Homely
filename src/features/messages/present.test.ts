import {
  hasContactDetails,
  newestFirst,
  reportText,
  whenFull,
  whenShort,
  type Message,
} from './present';

const m = (id: string, created_at: string): Message => ({
  id,
  created_at,
  conversation_id: 'c',
  sender_id: 'u',
  body: id,
});

it('orders by time to the microsecond, then id, and shows each message once', () => {
  const a = m('a', '2026-12-24T10:00:00.000001+00:00');
  const b = m('b', '2026-12-24T10:00:00.000002+00:00');
  const c = m('c', '2026-12-24T10:00:00.000002+00:00');
  expect(newestFirst([a, c, b, a]).map((x) => x.id)).toEqual(['c', 'b', 'a']);
});

it('shows Lagos time: just before midnight in London is already the next day', () => {
  expect(whenShort('2026-12-24T23:05:00+00:00', '2026-12-25')).toBe('12:05 am');
  expect(whenShort('2026-12-24T13:05:00+00:00', '2026-12-25')).toBe('24 Dec');
  expect(whenFull('2026-12-24T13:05:00+00:00', '2026-12-25')).toBe('24 Dec, 2:05 pm');
});

it.each([
  'Call me on 0803 123 4567',
  '+234 (803) 123-4567',
  'ada@example.com',
  'Send it to my account number',
  '0123456789 GTB',
  'Do you take Opay?',
])('notices contact or bank details: %s', (text) => expect(hasContactDetails(text)).toBe(true));

it.each([
  'Is there parking for 2 cars?',
  '2026-12-25 to 2026-12-27, 4 guests',
  'Is 150000 a night final?',
  'We land at 14:30 on 25/12/2026',
])('leaves ordinary messages alone: %s', (text) => expect(hasContactDetails(text)).toBe(false));

it('a report says the reason, and the details if there are any', () => {
  expect(reportText('rude', '  ')).toBe('Rude or threatening');
  expect(reportText('other', ' Shouting ')).toBe('Something else: Shouting');
  expect(reportText('other', 'x'.repeat(5000)).length).toBeLessThanOrEqual(1000);
});
