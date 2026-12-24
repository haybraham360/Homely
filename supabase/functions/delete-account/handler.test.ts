// The delete-account function: who may call it, what it refuses, and the order of steps.
import { assertEquals } from '../search/assert.ts';
import { createHandler, type DeleteDeps } from './handler.ts';

const KEY = 'sb_publishable_test';

function fake(over: Partial<DeleteDeps> = {}) {
  const calls: string[] = [];
  const deps: DeleteDeps = {
    publishableKeys: [KEY],
    readUser: (token) => Promise.resolve(token === 'good-token' ? 'user-1' : null),
    deleteData: (id) => {
      calls.push(`data:${id}`);
      return Promise.resolve(null);
    },
    signOutEverywhere: (token) => {
      calls.push(`signout:${token === 'good-token'}`);
      return Promise.resolve(true);
    },
    softDeleteSignIn: (id) => {
      calls.push(`auth:${id}`);
      return Promise.resolve(true);
    },
    forgetSignIns: (id) => {
      calls.push(`log:${id}`);
      return Promise.resolve(true);
    },
    ...over,
  };
  return { deps, calls };
}

function post(headers: Record<string, string> = {}, method = 'POST') {
  return new Request('http://localhost/functions/v1/delete-account', {
    method,
    headers: { apikey: KEY, authorization: 'Bearer good-token', ...headers },
  });
}

async function code(res: Response) {
  return ((await res.json()) as { error?: { code: string } }).error?.code;
}

Deno.test(
  'deletes the signed-in person: data first, then sessions, then the sign-in and its log',
  async () => {
    const f = fake();
    const res = await createHandler(f.deps)(post());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { deleted: true });
    assertEquals(f.calls, ['data:user-1', 'signout:true', 'auth:user-1', 'log:user-1']);
  },
);

Deno.test('the account is deleted even if its sign-in log could not be cleared yet', async () => {
  for (const forgetSignIns of [
    () => Promise.resolve(false),
    () => Promise.reject(new Error('down')),
  ]) {
    const res = await createHandler(fake({ forgetSignIns }).deps)(post());
    assertEquals(res.status, 200);
  }
});

Deno.test('the person comes only from the session token, never from the request', async () => {
  const f = fake();
  const req = new Request('http://localhost/functions/v1/delete-account', {
    method: 'POST',
    headers: {
      apikey: KEY,
      authorization: 'Bearer good-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ user_id: 'someone-else' }),
  });
  await createHandler(f.deps)(req);
  assertEquals(f.calls[0], 'data:user-1');
});

Deno.test('refuses without our key, without POST, or without a valid sign-in', async () => {
  const f = fake();
  const h = createHandler(f.deps);
  assertEquals((await h(post({ apikey: 'wrong' }))).status, 401);
  assertEquals((await h(post({}, 'GET'))).status, 405);
  const noToken = await h(post({ authorization: '' }));
  assertEquals(noToken.status, 401);
  assertEquals(await code(noToken), 'not_signed_in');
  assertEquals(await code(await h(post({ authorization: 'Bearer bad-token' }))), 'not_signed_in');
  assertEquals(f.calls, []);
});

Deno.test('an upcoming booking or hosting stops it before anything is removed', async () => {
  for (const reason of ['has_upcoming_booking', 'host_contact_support'] as const) {
    const f = fake({ deleteData: () => Promise.resolve(reason) });
    const res = await createHandler(f.deps)(post());
    assertEquals(res.status, 409);
    assertEquals(await code(res), reason);
    assertEquals(f.calls, []);
  }
});

Deno.test('if the sign-in cannot be removed, it says so, and trying again is safe', async () => {
  const f = fake({ softDeleteSignIn: () => Promise.resolve(false) });
  const res = await createHandler(f.deps)(post());
  assertEquals(res.status, 500);
  assertEquals(await code(res), 'unavailable');
});

Deno.test('an unexpected failure says nothing about what went wrong inside', async () => {
  const f = fake({ deleteData: () => Promise.reject(new Error('secret detail')) });
  const res = await createHandler(f.deps)(post());
  assertEquals(res.status, 500);
  const body = await res.text();
  assertEquals(body.includes('secret detail'), false);
});
