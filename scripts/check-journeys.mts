// `npm run test:journeys`: the journeys in docs/11 against the real local database, sign-in and
// functions, as two people with the app's own rights. Paystack is not called: the payment is
// recorded the way settlePayment() does once Paystack has said yes. Removes what it adds.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import { addDays, todayInLagos } from '../supabase/functions/_shared/dates.ts';
import { API, localKeys, sql, startFunctions } from './local-stack.mts';
import { closeReviewer, openReviewer } from './reviewer-account.ts';
import { target } from './target.mts';

const KEY = localKeys().publishable;
const MAIL = 'http://127.0.0.1:54324/api/v1';
const stamp = Date.now();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
let failed = 0;
function check(ok: boolean, what: string) {
  console.log(ok ? '  ok  ' : '  FAIL', what);
  if (!ok) failed++;
}

type Person = { db: SupabaseClient<Database>; id: string; token: string };
/** The code in the newest email to this address. */
async function emailedCode(email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const found = await fetch(`${MAIL}/search?query=${encodeURIComponent(`to:${email}`)}`);
    const { messages } = (await found.json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const mail = (await (await fetch(`${MAIL}/message/${messages[0].ID}`)).json()) as {
        Text: string;
      };
      const code = /\b\d{6}\b/.exec(mail.Text)?.[0];
      if (!code) throw new Error('the email has no code');
      return code;
    }
    await wait(250);
  }
  throw new Error('the email never came');
}

/** Signs in with the emailed code, as the app does. */
async function signIn(name: string): Promise<Person> {
  const email = `journey-${name}-${stamp}@test.homely`;
  const db = createClient<Database>(API, KEY, { auth: { persistSession: false } });
  const asked = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (asked.error) throw new Error(`no code for ${name}: ${asked.error.message}`);
  const token = await emailedCode(email);
  const { data, error } = await db.auth.verifyOtp({ email, token, type: 'email' });
  if (error || !data.session) throw new Error(`the code was refused for ${name}`);
  await db.from('profiles').update({ first_name: name }).eq('id', data.session.user.id);
  return { db, id: data.session.user.id, token: data.session.access_token };
}

async function call(name: string, body: object, token?: string) {
  const answer = await fetch(`${API}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: answer.status, body: (await answer.json()) as any };
}

const stop = await startFunctions({
  IP_HASH_SALT: 'journeys-only',
  PAYSTACK_SECRET_KEY: 'sk_test_not_a_real_key',
});
const GUEST_PHONE = '+2348030000077';
let stay = '';
try {
  // The host's own copy of a sample stay, so nothing else is touched.
  const host = await signIn('Ngozi');
  const guest = await signIn('Ada');
  const other = await signIn('Tunde');
  await guest.db.from('profiles').update({ phone: GUEST_PHONE }).eq('id', guest.id);
  sql(`insert into user_roles (user_id, role) values ('${host.id}', 'host')`);
  stay =
    sql(`with l as (insert into listings (external_ref, host_id, title, description, property_type, area_slug, public_lat, public_lng,
      max_guests, bedrooms, beds, bathrooms, nightly_price_kobo, cleaning_fee_kobo, tags, check_in_time, check_out_time, status, is_sample)
    select 'journey-${stamp}', '${host.id}', 'Journey flat', description, property_type, 'lekki-phase-1', public_lat, public_lng,
      4, 2, 2, 2, 4000000, 0, tags, '14:00', '11:00', 'published', true from listings where is_sample limit 1 returning id)
    select id from l`);
  sql(`insert into listing_private (listing_id, address, exact_lat, exact_lng, access_instructions, contact_phone)
    values ('${stay}', '1 Journey Close', 6.45, 3.47, 'Ring twice', '+2348030000000')`);

  console.log('Search, edit the price, open a stay, pay, see the address');
  const checkIn = addDays(todayInLagos(), 40);
  const checkOut = addDays(checkIn, 2);
  const found = await call('search', {
    text: 'I wan stay for Lekki, 2 room, make e no pass 100k',
    filters: null,
    offset: 0,
  });
  check(found.status === 200 && found.body.total > 0, 'a Pidgin search finds stays');
  const edited = await call('search', {
    text: null,
    filters: {
      ...found.body.filters,
      nightly_max_kobo: 4_000_000,
      check_in: checkIn,
      check_out: checkOut,
    },
    offset: 0,
  });
  const hit = edited.body.listings?.find((l: { id: string }) => l.id === stay);
  check(Boolean(hit), 'with a lower price and dates, the stay is there');
  const quote = await guest.db.rpc('quote_booking', {
    p_listing: stay,
    p_in: checkIn,
    p_out: checkOut,
    p_guests: 2,
  });
  const total = quote.data?.[0]?.total_kobo;
  check(
    Boolean(total) && hit?.total_kobo === total,
    'the stay page has the same total as the search',
  );
  const book = () => {
    const id = sql(
      `select id from create_booking('${guest.id}', '${stay}', '${checkIn}', '${checkOut}', 2)`,
    );
    sql(
      `insert into payments (booking_id, reference, amount_kobo) values ('${id}', 'homely_journey_${id}', ${total})`,
    );
    return id;
  };
  const address = async (who: Person) =>
    (await who.db.from('listing_private').select('address').eq('listing_id', stay)).data?.[0]
      ?.address;
  const trip = book();
  check((await address(guest)) === undefined, 'before paying, no address');
  check(
    sql(`select confirm_payment('homely_journey_${trip}', ${total}, 'NGN', 'tx', 'card')`) ===
      'confirmed',
    'the payment confirms it',
  );
  check((await address(guest)) === '1 Journey Close', 'after paying, the address');
  check((await address(other)) === undefined, 'and for nobody else');
  const taken = await other.db.rpc('is_available', {
    p_listing: stay,
    p_in: checkIn,
    p_out: checkOut,
  });
  check(taken.data === false, 'the dates are taken for everyone else');

  console.log('Message a host, get a reply');
  const chat = await guest.db.rpc('start_conversation', { p_listing: stay });
  const say = (who: Person, body: string) =>
    who.db.from('messages').insert({ conversation_id: chat.data!, sender_id: who.id, body });
  check(!(await say(guest, 'Is there parking?')).error, 'the guest asks');
  check(!(await say(host, 'Yes, for two cars.')).error, 'the host replies');
  const read = await guest.db.from('messages').select('body').eq('conversation_id', chat.data!);
  check(read.data?.length === 2, 'the guest sees both');
  check(Boolean((await say(other, 'hello')).error), 'nobody else can write in it');

  console.log('Hosting');
  const mine = await host.db.rpc('host_bookings');
  check(
    mine.data?.length === 1 && mine.data[0]!.guest_first_name === 'Ada',
    'the host sees who is coming',
  );
  check(mine.data?.[0]?.guest_phone === GUEST_PHONE, 'and can call them');
  const block = await host.db.rpc('block_dates', {
    p_listing: stay,
    p_from: checkIn,
    p_to: checkOut,
  });
  check(block.error?.message === 'dates_booked', 'and cannot block booked nights');

  console.log('Cancel and see the refund');
  const preview = await call('cancel-booking', { booking_id: trip, preview: true }, guest.token);
  check(preview.body.refund_kobo === total, 'all of it, 40 days before');
  const twice = await Promise.all(
    [1, 2].map(() =>
      call(
        'cancel-booking',
        { booking_id: trip, preview: false, expected_refund_kobo: total },
        guest.token,
      ),
    ),
  );
  check(
    twice.some((t) => t.status === 200),
    'cancelled, tapping twice',
  );
  const refunds = await guest.db.from('refunds').select('amount_kobo');
  check(
    refunds.data?.length === 1 && refunds.data[0]!.amount_kobo === total,
    'one refund, for all of it',
  );
  check((await address(guest)) === undefined, 'the address is hidden again');
  const again = await other.db.rpc('is_available', {
    p_listing: stay,
    p_in: checkIn,
    p_out: checkOut,
  });
  check(again.data === true, 'and the dates are free again');

  console.log('A store reviewer signs in with a password');
  const admin = createClient<Database>(API, target().key, { auth: { persistSession: false } });
  const email = `journey-reviewer-${stamp}@test.homely`;
  const phone = () => createClient<Database>(API, KEY, { auth: { persistSession: false } });
  const enter = (password: string) => phone().auth.signInWithPassword({ email, password });
  const first = await openReviewer(admin, email);
  const inside = phone();
  const entered = await inside.auth.signInWithPassword({ email, password: first });
  const profile = await inside.from('profiles').select('first_name').single();
  check(!entered.error && profile.data?.first_name === 'Reviewer', 'in, with a name already');
  const roles = await inside.from('user_roles').select('role');
  check(roles.data?.length === 0, 'as an ordinary guest');
  const second = await openReviewer(admin, email);
  check(
    (await enter(first)).error?.code === 'invalid_credentials',
    'an old password stops working',
  );
  check(!(await enter(second)).error, 'the new one works');
  await closeReviewer(admin, email);
  check(Boolean((await enter(second)).error), 'closed: no password works');
  // Supabase still sends a closed account a code, so try the code itself.
  const late = phone();
  const asked = await late.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  const tried = asked.error
    ? asked
    : await late.auth.verifyOtp({ email, token: await emailedCode(email), type: 'email' });
  console.log(
    `       (code: ${asked.error?.code ?? 'sent'}, used: ${tried.error?.code ?? 'ACCEPTED'})`,
  );
  const stillIn = (await late.auth.getSession()).data.session;
  check(Boolean(tried.error) && !stillIn, 'nor does an emailed code');
  check(
    Boolean((await inside.auth.refreshSession()).error),
    'and a phone still signed in is let go',
  );
  const third = await openReviewer(admin, email);
  const { data: back } = await inside.auth.signInWithPassword({ email, password: third });
  const gone = await call('delete-account', {}, back.session?.access_token);
  check(gone.status === 200, 'the reviewer can delete the account');
  const fourth = await openReviewer(admin, email);
  check(!(await enter(fourth)).error, 'and opening it again makes a new one');
  sql(
    `insert into user_roles (user_id, role) select id, 'operator' from auth.users where email = '${email}'`,
  );
  const why = (run: Promise<unknown>) =>
    run.then(
      () => 'allowed',
      (e: Error) => e.message,
    );
  check(
    (await why(openReviewer(admin, email))).includes('has the operator role'),
    'never opened with extra rights',
  );
  check((await why(closeReviewer(admin, email))) === 'allowed', 'but always closed');
  const real = `journey-Ada-${stamp}@test.homely`;
  const both = [await why(openReviewer(admin, real)), await why(closeReviewer(admin, real))];
  check(
    both.every((w) => w.includes('belongs to someone else')),
    "a real guest's account is never touched",
  );
} catch (e) {
  failed++;
  console.log('  FAIL', (e as Error).message);
} finally {
  await stop();
  const people = `(select id from auth.users where email like 'journey-%-${stamp}@test.homely')`;
  if (stay) {
    sql(`begin;
      delete from notifications where user_id in ${people};
      delete from refunds where payment_id in (select p.id from payments p join bookings b on b.id = p.booking_id where b.listing_id = '${stay}');
      delete from payments where booking_id in (select id from bookings where listing_id = '${stay}');
      delete from payouts where booking_id in (select id from bookings where listing_id = '${stay}');
      delete from conversations where listing_id = '${stay}';
      delete from bookings where listing_id = '${stay}';
      delete from listings where id = '${stay}';
      commit;`);
  }
  sql(`delete from auth.users where id in ${people}`);
  sql(
    `delete from search_logs where created_at > to_timestamp(${stamp / 1000}) and query like 'I wan stay for Lekki%'`,
  );
  const left = sql(
    `select count(*) from auth.users where email like 'journey-%-${stamp}@test.homely'`,
  );
  console.log(`Left behind: ${left}`);
}
console.log(failed ? `${failed} failed` : 'Every journey works');
process.exit(failed ? 1 : 0);
