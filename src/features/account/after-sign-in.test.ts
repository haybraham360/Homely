import { Platform } from 'react-native';

import { askToSignIn, finishSignIn, settleSignIn } from './after-sign-in';

const mockCalls: string[] = [];
jest.mock('expo-router', () => ({
  router: {
    push: (to: string) => mockCalls.push(`push ${to}`),
    back: () => mockCalls.push('back'),
    replace: (to: string) => mockCalls.push(`replace ${to}`),
    canGoBack: () => true,
  },
}));

it('closes the sheet before opening what the person was doing, so that page stays open', () => {
  askToSignIn(() => mockCalls.push('open booking'));
  finishSignIn();
  // The sheet settles again as it closes: nothing may run twice.
  settleSignIn(true);
  expect(mockCalls).toEqual(['push /sign-in', 'back', 'open booking']);
});

describe('in a browser, where going back finishes later', () => {
  const page = globalThis as unknown as Record<'addEventListener' | 'removeEventListener', unknown>;
  let wentBack: (() => void) | undefined;
  let clock = Date.now();
  beforeEach(() => {
    // Later each time, or the double-tap guard ignores the second sign-in.
    jest.useFakeTimers({ now: (clock += 5000) });
    mockCalls.length = 0;
    wentBack = undefined;
    jest.replaceProperty(Platform, 'OS', 'web' as typeof Platform.OS);
    page.addEventListener = (_: string, f: () => void) => (wentBack = f);
    page.removeEventListener = () => (wentBack = undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('waits until the browser has gone back, then opens the page once', () => {
    askToSignIn(() => mockCalls.push('open booking'));
    finishSignIn();
    expect(mockCalls).toEqual(['push /sign-in', 'back']);
    wentBack?.();
    jest.runAllTimers();
    expect(mockCalls).toEqual(['push /sign-in', 'back', 'open booking']);
  });

  it('still opens the page if the browser never says so', () => {
    askToSignIn(() => mockCalls.push('open booking'));
    finishSignIn();
    jest.runAllTimers();
    expect(mockCalls).toEqual(['push /sign-in', 'back', 'open booking']);
  });
});
