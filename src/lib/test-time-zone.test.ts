// Guards jest.global-setup.js: unit tests must run far from Lagos time.
it('runs unit tests in a time zone far from Lagos', () => {
  expect(new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset()).toBe(-14 * 60);
});
