// Checks live chat for real, against the local database only: a guest, a host and a stranger listen
// at once (docs/09: a third person receives nothing). Needs 'npm run db:start'. Removes what it adds.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const URL_ = 'http://127.0.0.1:54321',
  KEY = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const sql = (q: string) =>
  execFileSync('docker', [
    'exec',
    '-i',
    'supabase_db_homely',
    'psql',
    '-U',
    'postgres',
    '-At',
    '-c',
    q,
  ])
    .toString()
    .trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now();
async function person(name: string) {
  const c = createClient(URL_, KEY, { auth: { persistSession: false } });
  const email = `live-${name}-${stamp}@test.homely`,
    password = 'local-only-Pw-12345';
  const up = await c.auth.signUp({ email, password });
  if (up.error) throw new Error(`${name}: ${up.error.message}`);
  sql(`update auth.users set email_confirmed_at = now() where email = '${email}'`);
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`${name}: ${error?.message ?? 'no session'}`);
  return { c, id: data.user.id as string, got: [] as string[] };
}
const ids: string[] = [];
let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(ok ? 'ok  ' : 'FAIL', what);
  if (!ok) failed++;
};
let restore = '';
try {
  const [guest, host, other] = [await person('guest'), await person('host'), await person('other')];
  ids.push(guest.id, host.id, other.id);
  const listing = sql(`select id from listings where is_sample limit 1`);
  const chat = sql(
    `insert into conversations (listing_id, guest_id, host_id) values ('${listing}','${guest.id}','${host.id}') returning id`,
  ).split('\n')[0];
  for (const p of [guest, host, other]) {
    // The stranger asks for everything, with no filter, and for this chat by its id.
    const filters =
      p === other ? [undefined, `conversation_id=eq.${chat}`] : [`conversation_id=eq.${chat}`];
    for (const [i, filter] of filters.entries())
      await new Promise<void>((ok, no) => {
        p.c
          .channel(`t${i}`)
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'messages', ...(filter ? { filter } : {}) },
            (m: any) => p.got.push(m.new.body),
          )
          .subscribe((s: string, e: any) =>
            s === 'SUBSCRIBED'
              ? ok()
              : s === 'CHANNEL_ERROR' || s === 'TIMED_OUT'
                ? no(e ?? new Error(s))
                : undefined,
          );
      });
  }
  await wait(3000);
  const send = (p: typeof guest, body: string) =>
    p.c.from('messages').insert({ conversation_id: chat, sender_id: p.id, body });
  check(!(await send(guest, 'one')).error, 'guest sends');
  check(!(await send(host, 'two')).error, 'host replies');
  check(!!(await send(other, 'three')).error, 'stranger is refused');
  await wait(3000);
  check(guest.got.join() === 'one,two', `guest got: ${guest.got}`);
  check(host.got.join() === 'one,two', `host got: ${host.got}`);
  check(other.got.length === 0, `stranger got: ${other.got.length}`);
  await host.c.from('user_blocks').insert({ blocker_id: host.id, blocked_id: guest.id });
  check(
    !!(await send(guest, 'four')).error && !!(await send(host, 'five')).error,
    'after a block, neither can send',
  );
  for (const p of [guest, host, other]) await p.c.removeAllChannels();
} catch (e) {
  failed++;
  console.log('FAIL', (e as Error).message);
} finally {
  sql(
    `delete from auth.users where email like 'live-%-${stamp}@test.homely' and id not in (select guest_id from conversations union select host_id from conversations)`,
  );
  if (ids.length) {
    const l = ids.map((i) => `'${i}'`).join();
    sql(
      `delete from conversations where guest_id in (${l}); delete from auth.users where id in (${l});`,
    );
    console.log('left behind:', sql(`select count(*) from auth.users where id in (${l})`));
  }
  process.exit(failed ? 1 : 0);
}
