// `npm run demo`: the whole app on a phone with pretend payments. No Paystack account, no keys.
// Starts the server functions, a stand-in for Paystack and Expo, all on this computer, against the
// local database. Ctrl+C stops everything. `npm run test:demo` tries the whole journey by itself.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import { addDays, todayInLagos } from '../supabase/functions/_shared/dates.ts';
import { demoPaystack, type Books } from './demo-paystack.ts';
import { API, localKeys, sql, startFunctions } from './local-stack.mts';

const KEY = 'sk_test_homely_demo';
const PORT = 8792;
const EXPO_PORT = 8081;
const GUEST = 'guest@sample.homely.test';
const PASSWORD = 'homely-demo';
const checking = process.argv.includes('--check');

/** This computer's address on the home network, which the phone uses. */
function homeAddress(): string {
  const all = Object.entries(networkInterfaces())
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([name]) => name.startsWith('en'))
    .flatMap(([, list]) => list ?? []);
  const found = all.find((a) => a.family === 'IPv4' && !a.internal)?.address;
  if (!found)
    throw new Error('This computer is not on Wi-Fi. Connect it to the same Wi-Fi as your phone.');
  return found;
}

/** Remembers pretend payments between runs, so an older demo booking can still be cancelled. */
const FILE = new URL('../.expo/demo-payments.json', import.meta.url);
function readBooks(): Books {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as Books;
  } catch {
    return { payments: {}, refunds: [] };
  }
}

const stops: (() => unknown)[] = [];
let stopping = false;
async function finish(code: number): Promise<never> {
  if (!stopping) {
    stopping = true;
    for (const stop of stops.reverse()) await stop();
    process.exit(code);
  }
  return new Promise(() => {});
}

async function start(ip: string) {
  const keys = localKeys();
  if (sql('select count(*) from listings where is_sample') === '0') {
    throw new Error('There are no sample stays yet. Run `npm run seed` first.');
  }
  const admin = createClient<Database>(API, keys.secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Others on the same Wi-Fi can reach this computer's database, so only made-up stays may be in it.
  if (sql('select count(*) from listings where not is_sample') !== '0') {
    throw new Error('This database has real stays in it. The demo only runs with sample stays.');
  }
  // The seeded guest gets an easy password, on this computer's database only.
  const guest = sql(`select id from auth.users where email = '${GUEST}'`);
  if (!guest) throw new Error('The test guest is missing. Run `npm run seed` first.');
  const set = await admin.auth.admin.updateUserById(guest, {
    password: PASSWORD,
    email_confirm: true,
  });
  if (set.error) throw new Error('The demo guest could not be set up.');

  const books = readBooks();
  // The demo would refuse a refund of a payment it never took.
  const waiting =
    sql(`select distinct p.reference from refunds r join payments p on p.id = r.payment_id
    where r.status in ('requested', 'processing')`);
  if (waiting.split('\n').some((ref) => ref && !Object.hasOwn(books.payments, ref))) {
    throw new Error(
      'A refund from outside the demo is still waiting in this database. ' +
        'Finish it first, or start afresh with `npm run db:reset` and `npm run seed`.',
    );
  }
  const answer = demoPaystack({
    key: KEY,
    address: `http://${ip}:${PORT}`,
    appLink: (id, web) =>
      `${web ? 'http' : 'exp'}://${ip}:${EXPO_PORT}${web ? '' : '/--'}/trip/${encodeURIComponent(id)}?from=payment`,
    books,
    save: (now) => {
      mkdirSync(new URL('.', FILE), { recursive: true });
      writeFileSync(FILE, JSON.stringify(now));
    },
  });
  const server = createServer(async (req, res) => {
    let text = '';
    try {
      for await (const part of req) if ((text += part).length > 100_000) return req.destroy();
    } catch {
      return req.destroy(); // the phone lost its connection
    }
    let reply;
    try {
      const url = new URL(req.url ?? '/', 'http://demo');
      reply = answer({
        method: req.method ?? 'GET',
        path: url.pathname,
        query: url.searchParams,
        key: req.headers.authorization?.replace('Bearer ', ''),
        body: text.startsWith('{') ? JSON.parse(text) : undefined,
      });
    } catch {
      reply = { status: 400, json: { status: false, message: 'Bad request' } };
    }
    res.writeHead(reply.status, {
      'content-type': reply.html ? 'text/html; charset=utf-8' : 'application/json',
      'cache-control': 'no-store',
    });
    res.end(reply.html ?? JSON.stringify(reply.json));
  });
  await new Promise<void>((ready, failed) => {
    server.once('error', () => failed(new Error('The demo is already running in another window.')));
    server.listen(PORT, ready);
  });
  stops.push(() => server.close());

  const jobsKey = randomBytes(32).toString('hex');
  stops.push(
    await startFunctions({
      IP_HASH_SALT: randomBytes(32).toString('hex'),
      PAYSTACK_SECRET_KEY: KEY,
      PAYSTACK_DEMO_URL: `http://host.docker.internal:${PORT}`,
      PUBLIC_FUNCTIONS_URL: `http://${ip}:54321/functions/v1`,
      WEB_APP_URL: `http://${ip}:${EXPO_PORT}`,
      JOBS_SECRET: jobsKey,
    }),
  );
  // On a hosted project the database's own schedule calls these.
  const job = (name: string) =>
    fetch(`${API}/functions/v1/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-jobs-key': jobsKey },
      body: JSON.stringify({ job: name }),
      signal: AbortSignal.timeout(30_000),
    })
      .then((r) => r.ok)
      .catch(() => false);
  return { keys, job };
}

/** Books, pays, cancels and is refunded, as the app would, then removes what it added. */
async function check(
  ip: string,
  { keys, job }: Awaited<ReturnType<typeof start>>,
): Promise<number> {
  let failed = 0;
  const say = (ok: boolean, what: string) => {
    console.log(ok ? '  ok  ' : '  FAIL', what);
    if (!ok) failed++;
  };
  const server = `http://${ip}:54321`; // the way the phone comes in
  const db = createClient<Database>(server, keys.publishable, { auth: { persistSession: false } });
  const signed = await db.auth.signInWithPassword({ email: GUEST, password: PASSWORD });
  say(!signed.error, 'the demo guest signs in');
  const call = async (name: string, body: object) => {
    const r = await fetch(`${server}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        apikey: keys.publishable,
        'content-type': 'application/json',
        authorization: `Bearer ${signed.data.session!.access_token}`,
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  let booking = '';
  try {
    const stay = sql(
      "select id from listings where is_sample and status = 'published' order by id limit 1",
    );
    const nights = Number(sql(`select min_nights from listings where id = '${stay}'`));
    const p = {
      p_listing: stay,
      p_in: addDays(todayInLagos(), 200),
      p_out: addDays(todayInLagos(), 200 + nights),
      p_guests: 1,
    };
    const total = (await db.rpc('quote_booking', p)).data?.[0]?.total_kobo;
    const started = await call('create-booking', {
      listing_id: stay,
      check_in: p.p_in,
      check_out: p.p_out,
      guests: 1,
      expected_total_kobo: total,
    });
    booking = started.body.booking_id ?? '';
    const page: string = started.body.authorization_url ?? '';
    say(
      page.startsWith(`http://${ip}:${PORT}/pay/`),
      'the dates are held and the pretend page opens',
    );
    const state = async () =>
      (await db.from('bookings').select('status').eq('id', booking).single()).data?.status;
    await call('check-payment', { booking_id: booking });
    say((await state()) === 'held', 'opening it books nothing');
    const paid = await (await fetch(`${page}/yes`, { method: 'POST' })).text();
    say(paid.includes(`/--/trip/${booking}`), 'paying leads back to the app');
    await call('check-payment', { booking_id: booking });
    say((await state()) === 'confirmed', 'the booking is confirmed');
    const place = await db.from('listing_private').select('address').eq('listing_id', stay);
    say(place.data?.length === 1, 'and the address shows');
    const cancelled = await call('cancel-booking', {
      booking_id: booking,
      preview: false,
      expected_refund_kobo: total,
    });
    say(cancelled.status === 200, 'cancelled, for all of it');
    say(await job('send-refunds'), 'the refund job runs');
    const refund = await db
      .from('refunds')
      .select('amount_kobo, status, payments!inner(booking_id)')
      .eq('payments.booking_id', booking);
    say(
      refund.data?.[0]?.status === 'processed' && refund.data[0].amount_kobo === total,
      'and the refund is done',
    );
  } finally {
    if (/^[0-9a-f-]{36}$/.test(booking)) {
      sql(`begin;
        delete from notifications where booking_id = '${booking}';
        delete from refunds where payment_id in (select id from payments where booking_id = '${booking}');
        delete from payments where booking_id = '${booking}';
        delete from payouts where booking_id = '${booking}';
        delete from bookings where id = '${booking}';
        commit;`);
    }
  }
  console.log(failed ? `${failed} failed` : 'The demo works');
  return failed;
}

// Whatever goes wrong, stop the functions too.
for (const kind of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(kind, () => {
    console.error('The demo stopped because of a fault.');
    void finish(1);
  });
}
process.on('SIGINT', () => void finish(0));
process.on('SIGTERM', () => void finish(0));
try {
  const ip = homeAddress();
  console.log('Starting the demo. This takes about a minute the first time.');
  const running = await start(ip);
  if (checking) await finish((await check(ip, running)) ? 1 : 0);

  let turn = 0;
  const jobs = setInterval(() => {
    void running.job('send-refunds');
    if (++turn % 6 === 0) void running.job('reconcile-payments');
  }, 10_000);
  stops.push(() => clearInterval(jobs));
  console.log(`
Homely demo. Scan the code below with your phone, on the same Wi-Fi.
Use this at home only, never on public Wi-Fi: others there could open it too.

  Sign in as a guest:  ${GUEST}
  Password:            ${PASSWORD}

  Any other email works too. Its 6-digit code arrives here, on the phone or computer:
  http://${ip}:54324
  To see Hosting, sign in that way as host1@sample.homely.test

  Payments are pretend. Ctrl+C stops the demo.
`);
  const expo = spawn('npx', ['expo', 'start', '--port', String(EXPO_PORT)], {
    stdio: 'inherit',
    env: {
      ...process.env,
      EXPO_PUBLIC_SUPABASE_URL: `http://${ip}:54321`,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: running.keys.publishable,
      EXPO_PUBLIC_REVIEW_EMAIL: GUEST,
      REACT_NATIVE_PACKAGER_HOSTNAME: ip,
    },
  });
  stops.push(() => expo.kill('SIGINT'));
  expo.on('exit', (code) => void finish(code ?? 0));
} catch (error) {
  console.error((error as Error).message);
  await finish(1);
}
