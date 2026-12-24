// Guards jest.global-setup.js: unit tests must run far from Lagos time.
// TEST_TZ is set by `npm run test:zones`. Minutes behind UTC on 1 January.
const OFFSETS: Record<string, number> = {
  'Pacific/Kiritimati': -14 * 60,
  'Africa/Lagos': -60,
  'Europe/London': 0,
  'America/Los_Angeles': 8 * 60,
};

it('runs unit tests in the time zone asked for, far from Lagos by default', () => {
  const zone = process.env.TEST_TZ ?? 'Pacific/Kiritimati';
  expect(new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset()).toBe(OFFSETS[zone]);
});
