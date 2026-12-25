// Answers in Paystack's place for the online demo (docs/13): pretend money, sample stays only.
// Used as `fetch` by the Paystack calls, so everything above it runs as it would for real:
// a booking is still confirmed only by reading the payment back and calling confirm_payment().

export type DemoPayment = { id: number; status: string; amountKobo: number };
export type DemoRefund = { id: number; reference: string; amountKobo: number; note: string };

/** The demo tables. `start` and `refund` say false or null when the database refuses. */
export type DemoBooks = {
  start: (reference: string, amountKobo: number, callbackUrl: string) => Promise<boolean>;
  payment: (reference: string) => Promise<DemoPayment | null>;
  refund: (reference: string, amountKobo: number, note: string) => Promise<number | null>;
  refundById: (id: number) => Promise<DemoRefund | null>;
  refundsSince: (since: string, page: number, perPage: number) => Promise<{ refunds: DemoRefund[]; pageCount: number }>;
};

function ok(data: unknown, more: object = {}): Response {
  return Response.json({ status: true, data, ...more });
}

function no(status: number, message: string): Response {
  return Response.json({ status: false, message }, { status });
}

function refundReply(r: DemoRefund) {
  return {
    id: r.id,
    status: 'processed',
    domain: 'test',
    amount: r.amountKobo,
    merchant_note: r.note,
    transaction_reference: r.reference,
  };
}

/** `payPage` is the address of the web app's pretend payment page. */
export function demoFetch(books: DemoBooks, payPage: string): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const [, first, second, third] = url.pathname.split('/').map(decodeURIComponent);
    const ask = `${init?.method ?? 'GET'} ${url.pathname}`;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};

    if (ask === 'POST /transaction/initialize') {
      const reference = String(body.reference);
      if (!(await books.start(reference, Number(body.amount), String(body.callback_url)))) return no(400, 'Refused');
      return ok({ authorization_url: `${payPage}?ref=${encodeURIComponent(reference)}`, reference });
    }
    if (ask.startsWith('GET /transaction/verify/') && third) {
      const p = await books.payment(third);
      if (!p) return no(404, 'Transaction reference not found');
      return ok({
        id: p.id,
        domain: 'test',
        status: p.status,
        reference: third,
        amount: p.amountKobo,
        currency: 'NGN',
        channel: 'card',
        paid_at: null,
      });
    }
    if (ask === 'POST /refund') {
      const made = { reference: String(body.transaction), amountKobo: Number(body.amount), note: String(body.merchant_note) };
      const id = await books.refund(made.reference, made.amountKobo, made.note);
      return id === null ? no(400, 'Refund refused') : ok(refundReply({ id, ...made }));
    }
    if (ask === 'GET /refund') {
      const asked = url.searchParams;
      const { refunds, pageCount } = await books.refundsSince(
        asked.get('from') ?? '',
        Number(asked.get('page')),
        Number(asked.get('perPage')),
      );
      return ok(refunds.map(refundReply), { meta: { pageCount } });
    }
    if (ask.startsWith('GET /refund/') && first === 'refund' && second) {
      const found = await books.refundById(Number(second));
      return found ? ok(refundReply(found)) : no(404, 'Refund not found');
    }
    return no(404, 'Not found');
  };
}
