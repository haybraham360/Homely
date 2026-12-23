import { assertEquals } from './assert.ts';
import { redact, redactDeep } from './redact.ts';

Deno.test('emails and phone numbers are replaced', () => {
  assertEquals(redact('call me 08031234567 or ada.obi+x@mail.co.ng'), 'call me [phone] or [email]');
  assertEquals(redact('+234 803 123 4567 lekki'), '[phone] lekki');
  assertEquals(redact('0803-123-4567'), '[phone]');
});

Deno.test('budgets, dates and room counts are left alone', () => {
  const text = '2 bedroom lekki 25th to 27th under 150,000 or 1500000 total, 2026-12-25';
  assertEquals(redact(text), text);
});

Deno.test('redactDeep cleans every string in a parsed search', () => {
  assertEquals(
    redactDeep({ keywords: 'ring 08031234567', cannot_filter: ['host is a@b.co'], guests: 2, places: [] }),
    { keywords: 'ring [phone]', cannot_filter: ['host is [email]'], guests: 2, places: [] },
  );
});

Deno.test('slashes count as phone separators; budget ranges are not phone numbers', () => {
  assertEquals(redact('0803/123/4567'), '[phone]');
  assertEquals(redact('budget 50000-80000 naira'), 'budget 50000-80000 naira');
  assertEquals(redact('budget 150000 - 1200000'), 'budget 150000 - 1200000');
});

Deno.test('re-review: written date ranges are not phone numbers', () => {
  for (const text of [
    'lekki 24.12.2026 - 27.12.2026, 2 guests',
    '25/12/2026-28/12/2026 ikoyi',
    '2026-12-24 - 2026-12-27',
  ]) {
    assertEquals(redact(text), text);
  }
  assertEquals(redact('0803-123-4567 or 24.12.2026'), '[phone] or 24.12.2026');
});
