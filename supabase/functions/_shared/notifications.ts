// Push notifications and emails (docs/09). The database queues what to tell and hands it out once
// (claim_notifications). Push text never has the message, an address or an amount in it.
import { formatDateRange, type IsoDate } from './dates.ts';
import { formatNaira } from './money.ts';

export type Kind = 'booking_confirmed' | 'booking_cancelled' | 'payment_refunded' | 'checkin_tomorrow' | 'new_message' | 'operator_alert';
export type Notification = {
  id: string;
  channel: 'push' | 'email';
  kind: Kind;
  booking_id: string | null;
  conversation_id: string | null;
  to_host: boolean;
  email: string | null;
  tokens: string[] | null;
  /** The other person's first name. Null when they deleted their account. */
  other_name: string | null;
  stay: string | null;
  code: string | null;
  check_in: IsoDate | null;
  check_out: IsoDate | null;
  total_kobo: number | null;
  /** For a refund, that refund; for a cancellation, what it gives back. */
  refund_kobo: number | null;
  /** The refund is for paying twice: the booking itself didn't change. */
  extra_payment: boolean;
  /** For an operator: the names of what is wrong, with commas between. */
  alert: string | null;
};

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  data: { path: string };
  sound: 'default';
  channelId: 'default';
};
export type Email = { to: string; subject: string; text: string };

/**
 * People choose their own names, and here they stand inside Homely's words. Anything that could
 * pass for a message from us (sentences, numbers, links, our name) is left out.
 */
export function nameOf(n: Pick<Notification, 'other_name'>, otherwise: string): string {
  const name = (n.other_name ?? '').replace(/\s+/gu, ' ').trim();
  const plain = /^\p{L}[\p{L}\p{M}'’ -]*$/u.test(name) && [...name].length <= 30 &&
    name.split(' ').length <= 3 && !/homely|paystack|support|admin|team|official/i.test(name);
  return plain ? name : otherwise;
}

/** What each warning means, in the words of docs/runbook.md, "When a warning says operator_needed". */
const ALERTS: Record<string, string> = {
  refunds_not_sent: 'Refunds are waiting to be sent',
  refunds_needing_attention: 'A refund needs you',
  refunds_unfinished: 'A refund is taking too long',
  refunds_failed: 'A refund failed',
  payments_stuck: 'Someone may have paid and have no booking',
  payments_not_checked: "Payments aren't being checked",
  jobs_not_set_up: "The scheduled jobs aren't set up",
  paid_out_then_cancelled: 'A booking was cancelled after its host was paid',
  payouts_not_recorded: 'A payout was started and never recorded',
  payouts_to_decide: "A host's share needs deciding",
  app_crashes: 'The app has a new kind of crash',
};

export function alertLines(n: Pick<Notification, 'alert'>): string[] {
  return (n.alert ?? '').split(',').filter(Boolean).map((name) => ALERTS[name] ?? 'Something needs checking');
}

/** Which screen a tap opens. Hosts have no booking screen until Phase 10, so theirs opens the app. */
function pathFor(n: Notification): string {
  if (n.conversation_id) return `/chat/${n.conversation_id}`;
  if (n.to_host) return '/hosting';
  return n.booking_id ? `/trip/${n.booking_id}` : '/';
}

export function pushWords(n: Notification): { title: string; body: string } {
  switch (n.kind) {
    case 'new_message':
      return { title: 'Homely', body: `New message from ${nameOf(n, n.to_host ? 'a guest' : 'your host')}` };
    case 'booking_confirmed':
      return n.to_host
        ? { title: 'New booking', body: `${nameOf(n, 'A guest')} booked your stay.` }
        : { title: 'Booking confirmed', body: 'Your stay is booked. Open the app for the details.' };
    case 'booking_cancelled':
      return n.to_host
        ? { title: 'Booking cancelled', body: `The booking by ${nameOf(n, 'a guest')} was cancelled.` }
        : { title: 'Booking cancelled', body: 'Your booking was cancelled. Open the app for the details.' };
    case 'payment_refunded':
      if (n.extra_payment) {
        return { title: 'Extra payment returned', body: "You paid twice, so we returned the extra payment. Your booking hasn't changed." };
      }
      return { title: 'Refund sent', body: 'Your refund is on its way. Open the app for the details.' };
    case 'operator_alert': {
      const [first = 'Something needs checking', ...more] = alertLines(n);
      return { title: 'Homely needs you', body: more.length > 0 ? `${first}, and more. Open the runbook.` : `${first}. Open the runbook.` };
    }
    case 'checkin_tomorrow':
      return n.to_host
        ? { title: 'Check-in tomorrow', body: `${nameOf(n, 'A guest')} arrives tomorrow.` }
        : { title: 'Check-in tomorrow', body: 'Your stay starts tomorrow. Open the app for how to get in.' };
    // A kind the database learned before this code did must not stop everyone else's.
    default:
      return { title: 'Homely', body: 'Open the app to see what changed.' };
  }
}

export function pushesFor(n: Notification): PushMessage[] {
  const { title, body } = pushWords(n);
  return (n.tokens ?? []).map((to) => ({
    to,
    title,
    body,
    data: { path: pathFor(n) },
    sound: 'default',
    channelId: 'default',
  }));
}

/** Plain text. Null for what is never emailed. The address stays in the app. */
export function emailFor(n: Notification, today: IsoDate): Email | null {
  if (n.kind === 'operator_alert') {
    const lines = alertLines(n).map((line, i) => `- ${line} (${(n.alert ?? '').split(',').filter(Boolean)[i]})`);
    return n.email && lines.length > 0
      ? {
        to: n.email,
        subject: 'Homely needs you',
        text: `${lines.join('\n')}\n\nThe runbook, "When a warning says operator_needed", says what to do for each name.\n\nHomely\n`,
      }
      : null;
  }
  if (!n.email || !n.stay || !n.check_in || !n.check_out || !n.code || n.total_kobo === null) return null;
  const dates = formatDateRange(n.check_in, n.check_out, today);
  // One line each: a stay's name is written by its host.
  const stay = n.stay.replace(/\s+/g, ' ').trim();
  const about = `${stay}\n${dates}\nBooking code ${n.code}`;
  const write = (subject: string, ...lines: string[]): Email => ({
    to: n.email!,
    subject,
    text: [...lines, 'Homely'].join('\n\n') + '\n',
  });
  const takes = 'It can take up to 10 business days to reach you.';
  switch (n.kind) {
    case 'booking_confirmed':
      return n.to_host
        ? write(`New booking, ${dates}`, `${nameOf(n, 'A guest')} booked your stay.`, about)
        : write(
          `Booking confirmed, ${dates}`,
          'Your stay is booked.',
          about,
          `Total paid ${formatNaira(n.total_kobo)}`,
          "The address and how to get in are in the app, under Trips. Homely will never ask you to pay a host directly.",
        );
    case 'booking_cancelled':
      return n.to_host
        ? write(`Booking cancelled, ${dates}`, `The booking by ${nameOf(n, 'a guest')} was cancelled. These dates are open again.`, about)
        : write(
          `Booking cancelled, ${dates}`,
          'Your booking was cancelled.',
          about,
          n.refund_kobo ? `We're refunding ${formatNaira(n.refund_kobo)}. ${takes}` : 'There was no refund for this cancellation.',
        );
    case 'payment_refunded':
      if (n.refund_kobo && n.extra_payment) {
        return write(
          'We returned your extra payment',
          `You paid twice, so we returned the extra ${formatNaira(n.refund_kobo)}. Your booking hasn't changed. ${takes}`,
          about,
        );
      }
      return n.refund_kobo ? write('Your refund is on its way', `We refunded ${formatNaira(n.refund_kobo)}. ${takes}`, about) : null;
    default:
      return null;
  }
}

// ───────────── Sending ─────────────

/** `gone`: the app was removed from that phone. `later`: no clear answer, so try again. */
export type PushResult = { ticket: string } | { gone: true } | { failed: true } | { later: true };
export type EmailResult = 'sent' | 'failed' | 'later';

export type SendDeps = {
  claim: (limit: number) => Promise<Notification[]>;
  finish: (id: string, status: 'sent' | 'skipped' | 'failed') => Promise<void>;
  /** Same order as given. At most 100 at once. */
  push: (messages: PushMessage[]) => Promise<PushResult[]>;
  /** Null while emails are turned off. The id stops one email going twice. */
  email: ((email: Email, id: string) => Promise<EmailResult>) | null;
  /** With a time, only if the phone hasn't registered again since. */
  dropToken: (token: string, sentAt?: string) => Promise<void>;
  keepTickets: (tickets: { id: string; token: string }[]) => Promise<void>;
  /** Tickets old enough to ask about, and what became of them. */
  oldTickets: () => Promise<{ id: string; token: string; created_at: string }[]>;
  receipts: (ids: string[]) => Promise<Map<string, 'ok' | 'gone' | 'failed'>>;
  forgetTickets: (ids: string[]) => Promise<void>;
  today: () => IsoDate;
};

const PUSH_BATCH = 100;
const CLAIM = 50;

export async function sendNotifications(deps: SendDeps) {
  const count = { sent: 0, skipped: 0, failed: 0, later: 0 };
  const done = async (n: Notification, status: 'sent' | 'skipped' | 'failed') => {
    await deps.finish(n.id, status);
    count[status] += 1;
  };

  const work = await deps.claim(CLAIM);
  // One person's phones always go together, so each batch settles its own notifications.
  const batches: { n: Notification; messages: PushMessage[] }[][] = [[]];
  let size = 0;
  for (const n of work.filter((n) => n.channel === 'push')) {
    const messages = pushesFor(n);
    if (messages.length === 0) {
      await done(n, 'skipped');
      continue;
    }
    if (size + messages.length > PUSH_BATCH) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)!.push({ n, messages });
    size += messages.length;
  }

  for (const batch of batches) {
    if (batch.length === 0) continue;
    const messages = batch.flatMap((b) => b.messages);
    const answers = await deps.push(messages);
    let at = 0;
    // Marked first: whatever fails after this, nobody is told twice.
    for (const { n, messages: own } of batch) {
      const mine = own.map((_, i) => answers[at + i] ?? { later: true as const });
      at += own.length;
      // Once any phone has it, it is not sent again: the others would get it twice.
      if (mine.some((r) => 'ticket' in r)) await done(n, 'sent');
      else if (mine.some((r) => 'later' in r)) count.later += 1;
      else await done(n, mine.every((r) => 'gone' in r) ? 'skipped' : 'failed');
    }
    try {
      const tickets: { id: string; token: string }[] = [];
      for (const [i, m] of messages.entries()) {
        const r = answers[i];
        if (r && 'ticket' in r) tickets.push({ id: r.ticket, token: m.to });
        if (r && 'gone' in r) await deps.dropToken(m.to);
      }
      if (tickets.length > 0) await deps.keepTickets(tickets);
    } catch {
      // Only means a phone that is gone is noticed later.
      console.error(JSON.stringify({ event: 'push_tickets_not_kept' }));
    }
  }

  for (const n of work.filter((n) => n.channel === 'email')) {
    const email = deps.email ? emailFor(n, deps.today()) : null;
    // Off, or nothing to say. Never kept for later, so turning emails on sends no old news.
    if (!deps.email || !email) {
      await done(n, 'skipped');
      continue;
    }
    const result = await deps.email(email, n.id);
    if (result === 'later') count.later += 1;
    else await done(n, result);
  }

  return { ...count, phones_removed: await checkTickets(deps) };
}

/** Phones often turn out to be gone only here, some minutes after sending. */
async function checkTickets(deps: SendDeps): Promise<number> {
  const old = await deps.oldTickets();
  if (old.length === 0) return 0;
  const answers = await deps.receipts(old.map((t) => t.id));
  let removed = 0;
  for (const t of old) {
    if (answers.get(t.id) !== 'gone') continue;
    await deps.dropToken(t.token, t.created_at);
    removed += 1;
  }
  // Those with no answer yet are asked about again, until clean-up removes them after a day.
  const answered = old.filter((t) => answers.has(t.id)).map((t) => t.id);
  if (answered.length > 0) await deps.forgetTickets(answered);
  return removed;
}
