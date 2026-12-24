// Push notifications and emails (docs/09). The database queues what to tell and hands it out once
// (claim_notifications). Push text never has the message, an address or an amount in it.
import { formatDateRange, type IsoDate } from './dates.ts';
import { formatNaira } from './money.ts';

export type Kind = 'booking_confirmed' | 'booking_cancelled' | 'payment_refunded' | 'checkin_tomorrow' | 'new_message';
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
  stay: string;
  code: string | null;
  check_in: IsoDate | null;
  check_out: IsoDate | null;
  total_kobo: number | null;
  refund_kobo: number | null;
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

const nameOf = (n: Notification, otherwise: string) => n.other_name?.trim() || otherwise;

/** Which screen a tap opens. Hosts have no booking screen until Phase 10, so theirs opens the app. */
function pathFor(n: Notification): string {
  if (n.conversation_id) return `/chat/${n.conversation_id}`;
  return n.to_host || !n.booking_id ? '/' : `/trip/${n.booking_id}`;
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
      return { title: 'Refund sent', body: 'Your refund is on its way. Open the app for the details.' };
    case 'checkin_tomorrow':
      return n.to_host
        ? { title: 'Check-in tomorrow', body: `${nameOf(n, 'A guest')} arrives tomorrow.` }
        : { title: 'Check-in tomorrow', body: 'Your stay starts tomorrow. Open the app for how to get in.' };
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
  if (!n.email || !n.check_in || !n.check_out || !n.code || n.total_kobo === null) return null;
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
  dropToken: (token: string) => Promise<void>;
  keepTickets: (tickets: { id: string; token: string }[]) => Promise<void>;
  /** Tickets old enough to ask about, and what became of them. */
  oldTickets: () => Promise<{ id: string; token: string }[]>;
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
  const pushes: { n: Notification; m: PushMessage }[] = [];
  for (const n of work.filter((n) => n.channel === 'push')) {
    const messages = pushesFor(n);
    if (messages.length === 0) await done(n, 'skipped');
    pushes.push(...messages.map((m) => ({ n, m })));
  }

  const results = new Map<Notification, PushResult[]>();
  for (let i = 0; i < pushes.length; i += PUSH_BATCH) {
    const batch = pushes.slice(i, i + PUSH_BATCH);
    const answers = await deps.push(batch.map((p) => p.m));
    const tickets: { id: string; token: string }[] = [];
    for (const [at, { n, m }] of batch.entries()) {
      const answer = answers[at] ?? { later: true };
      results.set(n, [...(results.get(n) ?? []), answer]);
      if ('ticket' in answer) tickets.push({ id: answer.ticket, token: m.to });
      if ('gone' in answer) await deps.dropToken(m.to);
    }
    if (tickets.length > 0) await deps.keepTickets(tickets);
  }
  for (const [n, answers] of results) {
    // Once any phone has it, it is not sent again: the others would get it twice.
    if (answers.some((a) => 'ticket' in a)) await done(n, 'sent');
    else if (answers.some((a) => 'later' in a)) count.later += 1;
    else await done(n, answers.every((a) => 'gone' in a) ? 'skipped' : 'failed');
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
    await deps.dropToken(t.token);
    removed += 1;
  }
  // Those with no answer yet are asked about again, until clean-up removes them after a day.
  const answered = old.filter((t) => answers.has(t.id)).map((t) => t.id);
  if (answered.length > 0) await deps.forgetTickets(answered);
  return removed;
}
