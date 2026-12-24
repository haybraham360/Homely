// Messages typed offline are not lost, sent twice, or left for someone else (docs/09).
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { SendResult } from './api';
import type { Message, Unsent } from './present';

type Module = typeof import('./unsent');
let box: Module;
let disk: Record<string, string>;
const sent = (user: string, m: Unsent): SendResult => ({
  sent: { ...m, sender_id: user, created_at: '2026-12-24T10:00:00+00:00' } as Message,
});

/** A new start of the app, with the same phone storage. */
function restart() {
  jest.resetModules();
  jest.doMock('@/lib/device-store', () => ({
    readStored: async (key: string) => (disk[key] ? JSON.parse(disk[key]) : null),
    writeStored: async (key: string, value: unknown) => {
      disk[key] = JSON.stringify(value);
    },
    removeStored: async (key: string) => {
      delete disk[key];
    },
  }));
  box = jest.requireActual<Module>('./unsent');
}

beforeEach(async () => {
  await AsyncStorage.clear();
  disk = {};
  restart();
});

it('a message written with no network survives the app closing, then goes once', async () => {
  await box.addUnsent('u1', 'c1', ' Hello ');
  await box.sendUnsent('u1', async () => ({ later: true }), jest.fn());
  restart();
  const send = jest.fn(async (u: string, m: Unsent) => sent(u, m));
  const onSent = jest.fn();
  await box.sendUnsent('u1', send, onSent);
  await box.sendUnsent('u1', send, onSent);
  expect(send).toHaveBeenCalledTimes(1);
  expect(onSent).toHaveBeenCalledWith(expect.objectContaining({ body: 'Hello' }));
  expect(disk).toEqual({});
});

it('a retry uses the same id', async () => {
  await box.addUnsent('u1', 'c1', 'Hello');
  const ids: string[] = [];
  const lost = async (_: string, m: Unsent): Promise<SendResult> => {
    ids.push(m.id);
    return { later: true };
  };
  await box.sendUnsent('u1', lost, jest.fn());
  await box.sendUnsent('u1', lost, jest.fn());
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(1);
  expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

it('sends in the order written, one run at a time', async () => {
  await box.addUnsent('u1', 'c1', 'one');
  await box.addUnsent('u1', 'c1', 'two');
  const order: string[] = [];
  const slow = async (u: string, m: Unsent) => {
    await new Promise((r) => setTimeout(r, 5));
    order.push(m.body);
    return sent(u, m);
  };
  await Promise.all([box.sendUnsent('u1', slow, jest.fn()), box.sendUnsent('u1', slow, jest.fn())]);
  expect(order).toEqual(['one', 'two']);
});

it('a refused message stays, lets the next go, and is sent again only when asked', async () => {
  await box.addUnsent('u1', 'c1', 'one');
  await box.addUnsent('u1', 'c1', 'two');
  const send = jest.fn(async (u: string, m: Unsent): Promise<SendResult> =>
    m.body === 'one' ? { problem: 'unavailable' } : sent(u, m),
  );
  await box.sendUnsent('u1', send, jest.fn());
  await box.sendUnsent('u1', send, jest.fn());
  expect(send).toHaveBeenCalledTimes(2);
  const kept = JSON.parse(disk['messages.unsent']!).items as Unsent[];
  expect(kept).toEqual([expect.objectContaining({ body: 'one', problem: 'unavailable' })]);
  await box.retryUnsent(kept[0]!.id);
  await box.sendUnsent('u1', send, jest.fn());
  expect(send).toHaveBeenCalledTimes(3);
});

it("signing out removes them, and one person's are never sent as another", async () => {
  await box.addUnsent('u1', 'c1', 'private');
  restart();
  const send = jest.fn(async (u: string, m: Unsent) => sent(u, m));
  await box.sendUnsent('u2', send, jest.fn());
  expect(send).not.toHaveBeenCalled();
  await box.addUnsent('u1', 'c1', 'again');
  await box.forgetUnsent();
  expect(disk).toEqual({});
});

it('signed out while one is being sent: nothing is written back', async () => {
  await box.addUnsent('u1', 'c1', 'one');
  const onSent = jest.fn();
  await box.sendUnsent(
    'u1',
    async (u, m) => {
      await box.forgetUnsent();
      return sent(u, m);
    },
    onSent,
  );
  expect(onSent).not.toHaveBeenCalled();
  expect(disk).toEqual({});
});
