import { openPayPage } from './open-pay-page.web';

const calls: string[] = [];
const heard: Record<string, (e: { persisted: boolean }) => void> = {};
const real = globalThis.window;

beforeEach(() => {
  jest.useFakeTimers();
  calls.length = 0;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      history: { state: 1, replaceState: (_: unknown, __: string, to: string) => calls.push(to) },
      location: { assign: (to: string) => calls.push(to) },
      addEventListener: (name: string, f: (typeof heard)[string]) => (heard[name] = f),
      removeEventListener: (name: string) => delete heard[name],
    },
  });
});
afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: real });
});

it('leaves the payment status page behind, so Back never shows a fresh pay button', () => {
  void openPayPage('https://pay.test/x', 'b 1');
  expect(calls).toEqual(['/trip/b%201?from=payment', 'https://pay.test/x']);
});

it('ends when the browser brings this page back as it was', async () => {
  const open = openPayPage('https://pay.test/x', 'b1');
  heard.pageshow?.({ persisted: true });
  await expect(open).resolves.toBeUndefined();
});

it('ends by itself if the browser never leaves, so the button does not spin for ever', async () => {
  const open = openPayPage('https://pay.test/x', 'b1');
  jest.advanceTimersByTime(30_000);
  await expect(open).resolves.toBeUndefined();
});
