// Answers in Paystack's place for `npm run demo`: only what our functions ask for, with pretend
// money. Pure, so it can be tested without a network. No card is ever asked for.
export type Ask = {
  method: string;
  path: string;
  query?: URLSearchParams;
  key?: string;
  body?: any;
};
export type Answer = { status: number; json?: unknown; html?: string };

type Payment = {
  id: number;
  amount: number;
  booking: string;
  status: 'abandoned' | 'success' | 'failed';
  /** Paid from the web version. Missing on payments kept from before it. */
  web?: boolean;
};
type Refund = { id: number; reference: string; amount: number; note: string };
export type Books = { payments: Record<string, Payment>; refunds: Refund[] };

type Settings = {
  key: string;
  /** Where a phone reaches this. */
  address: string;
  /** The app's own address for a booking, or the web version's. */
  appLink: (bookingId: string, web: boolean) => string;
  books: Books;
  save: (books: Books) => void;
};

const naira = (kobo: number) =>
  `\u20A6${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const attr = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{font:18px/1.5 system-ui;margin:0;padding:32px 24px;max-width:480px;color:#1c1b2e}
button,a.b{display:block;width:100%;box-sizing:border-box;min-height:52px;margin:12px 0;padding:12px;font:600 18px system-ui;border-radius:12px;border:1px solid #2b2a6b;background:#2b2a6b;color:#fff;text-align:center;text-decoration:none}
button.q{background:#fff;color:#2b2a6b}</style><h1>${title}</h1>${body}</html>`;
}

export function demoPaystack(s: Settings): (ask: Ask) => Answer {
  const { payments, refunds } = s.books;
  /** Own payments only: a made-up name such as __proto__ is nobody's payment. */
  const find = (reference: unknown): Payment | undefined =>
    typeof reference === 'string' && Object.hasOwn(payments, reference)
      ? payments[reference]
      : undefined;
  const ok = (data: unknown, more: object = {}): Answer => ({
    status: 200,
    json: { status: true, data, ...more },
  });
  const no = (status: number, message: string): Answer => ({
    status,
    json: { status: false, message },
  });
  const nextId = () => Object.keys(payments).length + refunds.length + 1;
  const refund = (r: Refund) => ({
    id: r.id,
    status: 'processed',
    domain: 'test',
    amount: r.amount,
    merchant_note: r.note,
    transaction_reference: r.reference,
  });

  function pay(method: string, reference: string, choice: string | undefined): Answer {
    const p = find(reference);
    if (!p) return { status: 404, html: page('Not found', '<p>Start again in the app.</p>') };
    if (method === 'POST' && p.status !== 'success') {
      p.status = choice === 'yes' ? 'success' : 'failed';
      s.save(s.books);
    }
    if (p.status === 'success') {
      const link = attr(s.appLink(p.booking, p.web === true));
      return {
        status: 200,
        html: page(
          'Paid (pretend)',
          `<p>No real money moved.</p><a class="b" id="back" href="${link}">Back to Homely</a><p>If nothing happens, close this page.</p><script>location.href=document.getElementById('back').href</script>`,
        ),
      };
    }
    const failed =
      p.status === 'failed'
        ? '<p><strong>That payment was refused.</strong> Try again, or close this page.</p>'
        : '';
    const form = (to: string, label: string, look = '') =>
      `<form method="post" action="/pay/${attr(reference)}/${to}"><button${look}>${label}</button></form>`;
    return {
      status: 200,
      html: page(
        'Pretend payment',
        `${failed}<p>This is a demo. No real money moves, and no card is needed.</p>${form('yes', `Pay ${naira(p.amount)} (pretend)`)}${form('no', 'Pretend the card is refused', ' class="q"')}`,
      ),
    };
  }

  return ({ method, path, query, key, body }) => {
    const [, first, second, third] = path.split('/').map(decodeURIComponent);
    if (first === 'pay' && second) return pay(method, second, third);
    if (key !== s.key) return no(401, 'Invalid key');

    if (method === 'POST' && path === '/transaction/initialize') {
      const amount = Number(body?.amount);
      if (
        !/^homely-[\w-]+$/.test(String(body?.reference)) ||
        find(body.reference) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0
      ) {
        return no(400, 'Bad request');
      }
      payments[body.reference] = {
        id: nextId(),
        amount,
        booking: String(body.metadata?.booking_id),
        status: 'abandoned',
        web: /[?&]from=web(&|$)/.test(String(body.callback_url)),
      };
      s.save(s.books);
      return ok({
        authorization_url: `${s.address}/pay/${encodeURIComponent(body.reference)}`,
        reference: body.reference,
      });
    }
    if (method === 'GET' && first === 'transaction' && second === 'verify' && third) {
      const p = find(third);
      if (!p) return no(404, 'Transaction reference not found');
      return ok({
        id: p.id,
        domain: 'test',
        status: p.status,
        reference: third,
        amount: p.amount,
        currency: 'NGN',
        channel: 'card',
        paid_at: null,
      });
    }
    if (method === 'POST' && path === '/refund') {
      const p = find(body?.transaction);
      const before = refunds
        .filter((r) => r.reference === body?.transaction)
        .reduce((sum, r) => sum + r.amount, 0);
      if (p?.status !== 'success' || !(body.amount > 0) || before + body.amount > p.amount)
        return no(400, 'Refund refused');
      const made: Refund = {
        id: nextId(),
        reference: body.transaction,
        amount: body.amount,
        note: String(body.merchant_note),
      };
      refunds.push(made);
      s.save(s.books);
      return ok(refund(made));
    }
    if (method === 'GET' && path === '/refund') {
      return ok(query?.get('page') === '1' ? refunds.map(refund) : [], { meta: { pageCount: 1 } });
    }
    if (method === 'GET' && first === 'refund' && second) {
      const found = refunds.find((r) => String(r.id) === second);
      return found ? ok(refund(found)) : no(404, 'Refund not found');
    }
    return no(404, 'Not found');
  };
}
