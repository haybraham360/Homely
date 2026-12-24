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
