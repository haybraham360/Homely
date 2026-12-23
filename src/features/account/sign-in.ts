// Rules and wording for signing in with an emailed 6-digit code (docs/07, Sign in).
import { z } from 'zod';

type Checked = { ok: true; value: string } | { ok: false; error: string };

export const RESEND_SECONDS = 60;
export const FIRST_NAME_MAX = 60;

const email = z.email();

export function checkEmail(text: string): Checked {
  const value = text.trim().toLowerCase();
  return email.safeParse(value).success
    ? { ok: true, value }
    : { ok: false, error: 'Enter your email address, like ada@example.com.' };
}

export function checkCode(text: string): Checked {
  const value = text.replace(/\s+/g, '');
  return /^\d{6}$/.test(value)
    ? { ok: true, value }
    : { ok: false, error: 'Enter the 6-digit code from the email.' };
}

export function checkFirstName(text: string): Checked {
  const value = text.trim();
  if (!value) return { ok: false, error: 'Enter your first name.' };
  if (value.length > FIRST_NAME_MAX) return { ok: false, error: 'Use 60 characters or fewer.' };
  return { ok: true, value };
}

export type SignInErrorCode =
  'code_wrong' | 'too_many' | 'email_invalid' | 'offline' | 'unavailable';

/** Turns whatever Supabase Auth threw into one of our codes. Never shows the raw error. */
export function signInErrorCode(error: unknown): SignInErrorCode {
  const e = (error ?? {}) as { code?: unknown; name?: unknown; message?: unknown };
  if (e.name === 'AuthRetryableFetchError') return 'offline';
  // A failed connection is a TypeError from fetch, or the same words in a database error.
  if (/network request failed|failed to fetch/i.test(String(e.message ?? ''))) return 'offline';
  switch (e.code) {
    case 'otp_expired':
      return 'code_wrong';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'too_many';
    case 'email_address_invalid':
      return 'email_invalid';
    default:
      return 'unavailable';
  }
}

export function signInWords(code: SignInErrorCode): string {
  switch (code) {
    case 'code_wrong':
      return "That code didn't work. It may have run out after 10 minutes. Check it, or send a new code.";
    case 'too_many':
      return "You've asked for several codes. Use the newest one in your email, or try again later.";
    case 'email_invalid':
      return "We can't send a code to that address. Check it and try again.";
    case 'offline':
      return "You're offline. Connect to the internet, then try again.";
    case 'unavailable':
      return "Signing in isn't working right now. Try again in a minute.";
  }
}

/** Seconds until another code may be sent. */
export function resendWait(sentAt: number | null, now: number): number {
  if (sentAt === null) return 0;
  return Math.max(0, Math.ceil(RESEND_SECONDS - (now - sentAt) / 1000));
}

export function signOutWords(error: unknown): string {
  return signInErrorCode(error) === 'offline'
    ? signInWords('offline')
    : "Signing out isn't working right now. Try again in a minute.";
}
