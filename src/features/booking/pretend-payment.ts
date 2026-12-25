// The online demo's stand-in for Paystack's page (docs/13): asks the demo-pay function what is
// being paid, and answers yes or no. It confirms nothing; the server reads the payment back.
import { z } from 'zod';

import { getEnv } from '@/lib/env';
import { isOffline } from '@/lib/offline';
import { wholeFetch } from '@/lib/timed-fetch';

const TIMEOUT_MS = 20_000;
const Reply = z.object({
  status: z.string(),
  amount_kobo: z.number().int().positive(),
  callback_url: z.url({ protocol: /^https?$/ }),
});
export type PretendPayment = z.infer<typeof Reply>;

export type PretendErrorCode = 'not_found' | 'offline' | 'unavailable';

export class PretendError extends Error {
  constructor(readonly code: PretendErrorCode) {
    super(code);
    this.name = 'PretendError';
  }
}

export async function askPretendPayment(
  reference: string,
  answer?: 'yes' | 'no',
  fetchFn: typeof fetch = wholeFetch,
): Promise<PretendPayment> {
  const env = getEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const url = `${env.EXPO_PUBLIC_SUPABASE_URL.replace(/\/$/, '')}/functions/v1/demo-pay`;
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify({ reference, answer }),
      signal: controller.signal,
    });
    if (response.status === 404 || response.status === 400) throw new PretendError('not_found');
    const parsed = Reply.safeParse(await response.json().catch(() => null));
    if (!response.ok || !parsed.success) throw new PretendError('unavailable');
    return parsed.data;
  } catch (e) {
    if (e instanceof PretendError) throw e;
    const offline = !controller.signal.aborted && isOffline(String((e as Error)?.message));
    throw new PretendError(offline ? 'offline' : 'unavailable');
  } finally {
    clearTimeout(timer);
  }
}

export function pretendWords(code: PretendErrorCode): string {
  switch (code) {
    case 'not_found':
      return "We can't find that payment. Go to Trips and start again.";
    case 'offline':
      return "You're offline. Connect to the internet, then try again.";
    case 'unavailable':
      return "This page isn't working right now. Try again in a minute.";
  }
}
