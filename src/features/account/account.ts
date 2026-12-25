// Rules and wording for the Account tab (docs/07, Account; docs/10, Deleting an account).
import { FIRST_NAME_MAX } from './sign-in';

type Checked = { ok: true; value: string } | { ok: false; error: string };

/** The last name is optional. */
export function checkLastName(text: string): Checked {
  const value = text.trim();
  if (value.length > FIRST_NAME_MAX) return { ok: false, error: 'Use 60 characters or fewer.' };
  return { ok: true, value };
}

export type DeleteErrorCode =
  'has_upcoming_booking' | 'host_contact_support' | 'not_signed_in' | 'offline' | 'unavailable';

export function deleteWords(code: DeleteErrorCode): string {
  switch (code) {
    case 'has_upcoming_booking':
      return 'You have a booked stay. Cancel it or wait until it has finished, then delete your account.';
    case 'host_contact_support':
      return 'You host stays on Homely, so we close host accounts with you. Contact the Homely team.';
    case 'not_signed_in':
      return 'Your sign-in has ended, so you are signed out on this phone. If you were deleting your account, it may already be deleted. Sign in again to check.';
    case 'offline':
      return "You're offline. Connect to the internet, then try again.";
    case 'unavailable':
      return "We couldn't confirm your account was deleted. Try again in a minute.";
  }
}

export const DELETE_CONFIRM = {
  title: 'Delete your account?',
  message:
    'This removes your name, phone and saved stays, and signs you out on every phone. ' +
    'Records of past bookings and payments are kept, without your name. This can’t be undone.',
};

export function detailsWords(offline: boolean): string {
  return offline
    ? "You're offline. We'll load your details when you're back."
    : "Your details aren't loading right now. Try again in a minute.";
}

export function nameSaveWords(offline: boolean): string {
  return offline
    ? "You're offline. Connect to the internet, then try again."
    : "Your name isn't saving right now. Try again in a minute.";
}

/** A guest of the online demo has no email to sign in with again. */
export const GUEST_NO_EMAIL =
  "None. You're trying Homely as a guest, so signing out ends this account and its trips. Guest accounts are removed after two days.";

export const GUEST_SIGN_OUT =
  "You're a guest, so you can't sign back in to this account or see its trips again.";

export const NO_PHONE =
  "Not added yet. We ask when you first book. Your host uses this if you can't find the place.";
