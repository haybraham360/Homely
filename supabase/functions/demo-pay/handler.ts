// demo-pay (docs/13): the online demo's pretend payment page asks what is being paid, and says yes
// or no. Off everywhere else. Like Paystack's own page it goes by the payment's reference, which is
// random and known only to the person paying. It confirms nothing: check-payment and jobs do that.
import { z } from 'zod';

export type PretendPayment = { status: string; amountKobo: number; callbackUrl: string };

export type DemoPayDeps = {
  publishableKeys: string[];
  /** Whether this project takes pretend payments. Throws when its settings contradict each other. */
  on: () => boolean;
  read: (reference: string) => Promise<PretendPayment | null>;
  answer: (reference: string, paid: boolean) => Promise<void>;
};

const Input = z.object({
  reference: z.string().regex(/^homely-[0-9a-f-]{36}$/),
  answer: z.enum(['yes', 'no']).optional(),
});

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

const error = (status: number, code: string) => reply(status, { error: { code } });

export function createHandler(deps: DemoPayDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return error(405, 'invalid_request');
    try {
      if (!deps.on()) return error(404, 'demo_off');
    } catch {
      return error(503, 'unavailable');
    }
    const apikey = req.headers.get('apikey') ?? '';
    if (!apikey || !deps.publishableKeys.includes(apikey)) return error(401, 'invalid_request');
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return error(400, 'invalid_request');
    const { reference, answer } = parsed.data;
    try {
      if (answer) await deps.answer(reference, answer === 'yes');
      const found = await deps.read(reference);
      if (!found) return error(404, 'not_found');
      return reply(200, { status: found.status, amount_kobo: found.amountKobo, callback_url: found.callbackUrl });
    } catch {
      console.error(JSON.stringify({ event: 'demo_pay_failed' }));
      return error(503, 'unavailable');
    }
  };
}
