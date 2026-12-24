// Emails through Resend: https://resend.com/docs/api-reference/emails/send-email
// Off until both RESEND_API_KEY and EMAIL_FROM are set, which needs a web domain (docs/13).
import type { Email, EmailResult } from './notifications.ts';

const SEND = 'https://api.resend.com/emails';
const TIMEOUT_MS = 10_000;

type Deps = { fetchFn: typeof fetch; key: string | null; from: string | null };

/** Null while emails are off. */
export function emailSender({ fetchFn, key, from }: Deps) {
  if (!key || !from) return null;
  return async (email: Email, id: string): Promise<EmailResult> => {
    try {
      const response = await fetchFn(SEND, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          // Resend remembers it for 24 hours: the same id never sends twice.
          'idempotency-key': id,
        },
        body: JSON.stringify({ from, to: email.to, subject: email.subject, text: email.text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.ok) return 'sent';
      // 409: an earlier try with this id is still going. 429: over a limit.
      if (response.status === 409 || response.status === 429 || response.status >= 500) return 'later';
      console.error(JSON.stringify({ event: 'email_refused', alert: true, status: response.status }));
      return 'failed';
    } catch {
      return 'later';
    }
  };
}
