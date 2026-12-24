// Expo's push service: https://docs.expo.dev/push-notifications/sending-notifications/
// Free, and needs no key unless "enhanced push security" is turned on at expo.dev.
import { z } from 'zod';
import type { PushMessage, PushResult } from './notifications.ts';

const SEND = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
const TIMEOUT_MS = 10_000;

type Deps = { fetchFn: typeof fetch; accessToken: string | null };

const Outcome = z.union([
  z.object({ status: z.literal('ok'), id: z.string().optional() }),
  z.object({ status: z.literal('error'), details: z.object({ error: z.string().optional() }).nullish() }),
]);
const Tickets = z.object({ data: z.array(Outcome) });
const Receipts = z.object({ data: z.record(z.string(), Outcome) });

function post(deps: Deps, url: string, body: unknown): Promise<Response> {
  return deps.fetchFn(url, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      ...(deps.accessToken ? { authorization: `Bearer ${deps.accessToken}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** One answer for each message, in order. */
export async function sendPushes(deps: Deps, messages: PushMessage[]): Promise<PushResult[]> {
  const all = (r: PushResult) => messages.map(() => r);
  let response: Response;
  let raw: unknown;
  try {
    response = await post(deps, SEND, messages);
    raw = await response.json();
  } catch {
    return all({ later: true });
  }
  // Expo says to try again after 429 and 5xx, and that other refusals won't change.
  if (response.status === 429 || response.status >= 500) return all({ later: true });
  // One bad token can have the whole request refused, so it is found by halves: nobody else's
  // push is lost to it.
  if (!response.ok && messages.length > 1) {
    const half = Math.ceil(messages.length / 2);
    const parts = await Promise.all([
      sendPushes(deps, messages.slice(0, half)),
      sendPushes(deps, messages.slice(half)),
    ]);
    return parts.flat();
  }
  const parsed = Tickets.safeParse(raw);
  if (!response.ok || !parsed.success || parsed.data.data.length !== messages.length) {
    console.error(JSON.stringify({ event: 'push_refused', status: response.status }));
    return all({ failed: true });
  }
  return parsed.data.data.map((t): PushResult => {
    if (t.status === 'ok') return t.id ? { ticket: t.id } : { failed: true };
    if (t.details?.error === 'DeviceNotRegistered') return { gone: true };
    return t.details?.error === 'MessageRateExceeded' ? { later: true } : { failed: true };
  });
}

export async function pushReceipts(deps: Deps, ids: string[]): Promise<Map<string, 'ok' | 'gone' | 'failed'>> {
  const answers = new Map<string, 'ok' | 'gone' | 'failed'>();
  try {
    const response = await post(deps, RECEIPTS, { ids });
    const parsed = Receipts.safeParse(await response.json());
    if (!response.ok || !parsed.success) return answers;
    for (const [id, r] of Object.entries(parsed.data.data)) {
      if (r.status === 'ok') answers.set(id, 'ok');
      else {
        const why = r.details?.error;
        answers.set(id, why === 'DeviceNotRegistered' ? 'gone' : 'failed');
        // Our own set-up is wrong: nobody gets anything until it is fixed.
        if (why === 'InvalidCredentials' || why === 'MismatchSenderId') {
          console.error(JSON.stringify({ event: 'push_credentials', alert: true }));
        }
      }
    }
  } catch {
    // Asked again next time.
  }
  return answers;
}
