import { demoPaystack, type Ask, type Books } from './demo-paystack';

const KEY = 'sk_test_homely_demo';
let books: Books;
let ask: (a: Ask) => any;
beforeEach(() => {
  books = { payments: {}, refunds: [] };
  ask = demoPaystack({
    key: KEY,
    address: 'http://192.168.0.2:8792',
    appLink: (id, web) =>
      `${web ? 'http://192.168.0.2:8081' : 'exp://192.168.0.2:8081/--'}/trip/${id}?from=payment`,
    books,
    save: () => {},
  });
  ask({
    method: 'POST',
    path: '/transaction/initialize',
    key: KEY,
    body: { reference: 'homely-1', amount: '11000000', metadata: { booking_id: 'b1' } },
  });
});
const status = () =>
  ask({ method: 'GET', path: '/transaction/verify/homely-1', key: KEY }).json.data.status;

it('is paid only after someone taps Pay, never by opening the page', () => {
  expect(status()).toBe('abandoned');
  expect(ask({ method: 'GET', path: '/pay/homely-1' }).html).toContain('₦110,000');
  expect(status()).toBe('abandoned');
  expect(ask({ method: 'POST', path: '/pay/homely-1/no' }).html).toContain('refused');
  expect(status()).toBe('failed');
  expect(ask({ method: 'POST', path: '/pay/homely-1/yes' }).html).toContain(
    '/--/trip/b1?from=payment',
  );
  expect(status()).toBe('success');
  ask({ method: 'POST', path: '/pay/homely-1/no' });
  expect(status()).toBe('success');
});

it('refunds only what was paid, once', () => {
  const refund = (amount: number) =>
    ask({
      method: 'POST',
      path: '/refund',
      key: KEY,
      body: { transaction: 'homely-1', amount, merchant_note: 'n' },
    }).status;
  expect(refund(100)).toBe(400);
  ask({ method: 'POST', path: '/pay/homely-1/yes' });
  expect(refund(11000000)).toBe(200);
  expect(refund(1)).toBe(400);
});

it('answers nobody without the key, and knows no other payment', () => {
  expect(ask({ method: 'GET', path: '/transaction/verify/homely-1' }).status).toBe(401);
  expect(ask({ method: 'GET', path: '/transaction/verify/other', key: KEY }).status).toBe(404);
  expect(ask({ method: 'GET', path: '/pay/%3Cscript%3E' }).status).toBe(404);
});

it.each(['__proto__', 'constructor', 'toString'])(
  'a made-up payment changes nothing: %s',
  (name) => {
    expect(ask({ method: 'POST', path: `/pay/${name}/yes` }).status).toBe(404);
    expect(ask({ method: 'GET', path: `/transaction/verify/${name}`, key: KEY }).status).toBe(404);
    expect(
      ask({
        method: 'POST',
        path: '/transaction/initialize',
        key: KEY,
        body: { reference: name, amount: '1' },
      }).status,
    ).toBe(400);
    expect(({} as { status?: string }).status).toBeUndefined();
  },
);

it('sends someone who paid in a browser back there, and a phone back to the app', () => {
  const paid = (reference: string) =>
    ask({ method: 'POST', path: `/pay/${reference}/yes` }).html as string;
  ask({
    method: 'POST',
    path: '/transaction/initialize',
    key: KEY,
    body: {
      reference: 'homely-2',
      amount: '100',
      metadata: { booking_id: 'b2' },
      callback_url: 'http://x/payment-return?booking_id=b2&from=web',
    },
  });
  expect(paid('homely-2')).toContain('href="http://192.168.0.2:8081/trip/b2?from=payment"');
  expect(paid('homely-1')).toContain('href="exp://192.168.0.2:8081/--/trip/b1?from=payment"');
});
