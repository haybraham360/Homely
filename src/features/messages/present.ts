// Rules and wording for chats (docs/07 Messages and chat, docs/09).
import { formatDate, todayInLagos } from '@/lib/dates';

export type Conversation = {
  id: string;
  listing_id: string;
  listing_title: string;
  listing_area: string;
  i_am_host: boolean;
  other_id: string;
  /** Null when the other person deleted their account. */
  other_first_name: string | null;
  last_message_at: string;
  last_body: string | null;
  last_is_mine: boolean | null;
  unread: number;
  i_blocked: boolean;
  can_send: boolean;
  booked: boolean;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
};

/** Why a message will not go by itself. Null while it waits its turn or a connection. */
export type Problem = 'refused' | 'too_many' | 'unavailable';
export type Unsent = {
  id: string;
  conversation_id: string;
  body: string;
  problem: Problem | null;
};

export const MESSAGE_MAX = 2000;
export const PAY_ONLY_HERE = 'Pay only through Homely. Never send money to a host directly.';
export const KEEP_PAYMENT_HERE =
  "Keep payment on Homely so you're covered if something goes wrong.";

/** docs/10: old chats show this once an account is deleted. */
export function nameOf(c: Pick<Conversation, 'other_first_name'>): string {
  return c.other_first_name || 'Deleted user';
}

/** Newest first, as docs/09 orders them: by time, then id. Each message once. */
export function newestFirst(messages: Message[]): Message[] {
  const once = new Map(messages.map((m) => [m.id, m]));
  return [...once.values()].sort(
    (a, b) =>
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0) ||
      (a.id < b.id ? 1 : -1),
  );
}

const LAGOS_AHEAD_MS = 60 * 60 * 1000;

/** The time in Lagos, such as '2:05 pm', whatever the phone's time zone. */
export function timeInLagos(instant: string): string {
  const at = new Date(Date.parse(instant) + LAGOS_AHEAD_MS);
  const h = at.getUTCHours();
  const minutes = String(at.getUTCMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${minutes} ${h < 12 ? 'am' : 'pm'}`;
}

/** The time today, otherwise the date. */
export function whenShort(instant: string, today = todayInLagos()): string {
  const day = todayInLagos(Date.parse(instant));
  return day === today ? timeInLagos(instant) : formatDate(day, today);
}

/** In the chat itself: always with the time. */
export function whenFull(instant: string, today = todayInLagos()): string {
  const day = todayInLagos(Date.parse(instant));
  const time = timeInLagos(instant);
  return day === today ? time : `${formatDate(day, today)}, ${time}`;
}

const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
// 10 or more digits with the usual gaps: a phone number, or a bank account number (10 digits).
const LONG_NUMBER = /(?:\d[\s().+-]*){10,}/;
const DATES = /\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}/g;
const BANK =
  /\b(?:account\s*(?:number|no|details)|acct|bank\s*(?:transfer|details)|opay|palmpay|moniepoint|kuda)\b/i;

/** A phone number, email or bank details. Only used to show a reminder: nothing is blocked. */
export function hasContactDetails(text: string): boolean {
  return EMAIL.test(text) || BANK.test(text) || LONG_NUMBER.test(text.replace(DATES, ' '));
}

export function problemWords(problem: Problem): string {
  switch (problem) {
    case 'refused':
      return "This message can't be sent. You can no longer message this person here.";
    case 'too_many':
      return 'You sent many messages in a short time. Wait a minute, then try again.';
    case 'unavailable':
      return "We couldn't send this message. Try again in a moment.";
  }
}

export type StartErrorCode =
  | 'own_listing'
  | 'listing_unavailable'
  | 'cannot_message'
  | 'too_many_messages'
  | 'sign_in_required'
  | 'offline'
  | 'unavailable';

export function startWords(code: StartErrorCode): string {
  switch (code) {
    case 'own_listing':
      return 'This is your own stay.';
    case 'listing_unavailable':
      return "This stay isn't taking messages right now.";
    case 'cannot_message':
      return "You can't message this host.";
    case 'too_many_messages':
      return 'You started many chats in a short time. Wait a while, then try again.';
    case 'sign_in_required':
      return 'Your sign-in has ended. Sign in again to message the host.';
    case 'offline':
      return "You're offline. Connect to the internet to message the host.";
    case 'unavailable':
      return "We couldn't open the chat. Try again in a moment.";
  }
}

/** Why there is no box to type in. Null when there is one. */
export function closedWords(c: Conversation): string | null {
  if (c.can_send) return null;
  if (c.other_first_name === null)
    return 'This account was deleted, so you can no longer write here.';
  if (c.i_blocked) return `You blocked ${nameOf(c)}. Unblock to write again.`;
  return 'You can no longer write in this chat.';
}

export const REPORT_REASONS = [
  { value: 'pay_outside', label: 'Asked me to pay outside Homely' },
  { value: 'rude', label: 'Rude or threatening' },
  { value: 'not_real', label: "The stay isn't real or isn't as described" },
  { value: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['value'];
export const REPORT_DETAILS_MAX = 800;

export function reportText(reason: ReportReason, details: string): string {
  const label = REPORT_REASONS.find((r) => r.value === reason)!.label;
  const more = details.trim().slice(0, REPORT_DETAILS_MAX);
  return more ? `${label}: ${more}` : label;
}
