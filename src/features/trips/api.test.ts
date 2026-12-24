import { cancelBooking, CancelError, previewCancel } from './api';

const mockSession = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: () => mockSession() } } }));

const reply = (status: number, body: unknown) =>
  jest.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
const deps = (f: unknown) => ({
  fetchFn: f as typeof fetch,
  url: 'https://x.test/',
  publishableKey: 'pk',
});
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof CancelError ? e.code : 'other'),
  );

beforeEach(() => mockSession.mockResolvedValue({ data: { session: { access_token: 'tok' } } }));

it('a preview cancels nothing, and a cancel says the refund that was shown', async () => {
  const f = reply(200, { refund_kobo: 50, status: 'confirmed' });
  expect(await previewCancel('b1', deps(f))).toBe(50);
  expect(await cancelBooking('b1', 50, deps(f))).toBe(50);
  const calls = f.mock.calls as unknown as [string, RequestInit][];
  expect(calls[0]?.[0]).toBe('https://x.test/functions/v1/cancel-booking');
  expect(calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
    { booking_id: 'b1', preview: true },
    { booking_id: 'b1', preview: false, expected_refund_kobo: 50 },
  ]);
});

it('passes on known refusals, and treats anything else as unavailable', async () => {
  const refuse = (code: string) => deps(reply(409, { error: { code } }));
  expect(await codeOf(cancelBooking('b1', 0, refuse('refund_changed')))).toBe('refund_changed');
  expect(await codeOf(cancelBooking('b1', 0, refuse('cannot_cancel')))).toBe('cannot_cancel');
  expect(await codeOf(cancelBooking('b1', 0, refuse('weird')))).toBe('unavailable');
  expect(await codeOf(previewCancel('b1', deps(reply(200, { refund_kobo: 1.5 }))))).toBe(
    'unavailable',
  );
  expect(
    await codeOf(
      previewCancel(
        'b1',
        deps(() => Promise.reject(new Error('net'))),
      ),
    ),
  ).toBe('offline');
});

it('signed out, nothing is sent', async () => {
  mockSession.mockResolvedValue({ data: { session: null } });
  const f = reply(200, {});
  expect(await codeOf(previewCancel('b1', deps(f)))).toBe('not_signed_in');
  expect(f).not.toHaveBeenCalled();
});
