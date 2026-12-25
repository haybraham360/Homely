// The sign-in sheet with a stand-in Supabase. From docs/07: email code, then a first name if
// missing, then back to what the person was doing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import type { ReactNode } from 'react';

import { cancelSignIn, finishSignIn, settleSignIn } from '../account/after-sign-in';
import {
  fetchFirstName,
  saveFirstName,
  sendCode,
  signInAsGuest,
  signInWithPassword,
  verifyCode,
} from '../account/api';
import { SignInScreen } from '../account/sign-in-screen';

jest.mock('../account/api', () => ({
  sendCode: jest.fn(),
  signInAsGuest: jest.fn(),
  verifyCode: jest.fn(),
  signInWithPassword: jest.fn(),
  fetchFirstName: jest.fn(),
  saveFirstName: jest.fn(),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({})) }));
let mockServer = 'https://x.supabase.co';
jest.mock('@/lib/env', () => ({ getEnv: () => ({ EXPO_PUBLIC_SUPABASE_URL: mockServer }) }));
jest.mock('../account/after-sign-in', () => ({
  finishSignIn: jest.fn(),
  cancelSignIn: jest.fn(),
  settleSignIn: jest.fn(),
}));
jest.mock('../account/session', () => ({
  useSession: jest.fn(() => ({ ready: true, session: null })),
}));

const send = jest.mocked(sendCode);
const verify = jest.mocked(verifyCode);
const firstName = jest.mocked(fetchFirstName);
const saveName = jest.mocked(saveFirstName);

function wrap({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockServer = 'https://x.supabase.co';
  send.mockResolvedValue(undefined);
  verify.mockResolvedValue('user-1');
  firstName.mockResolvedValue('Ada');
  saveName.mockResolvedValue(undefined);
});

async function reachCodeStep() {
  await render(<SignInScreen />, { wrapper: wrap });
  await fireEvent.changeText(screen.getByLabelText('Email'), ' Ada@Example.com ');
  await fireEvent.press(screen.getByRole('button', { name: 'Email me a code' }));
  await screen.findByText('Check your email');
}

it('asks again for an email that is not one, without sending anything', async () => {
  await render(<SignInScreen />, { wrapper: wrap });
  await fireEvent.changeText(screen.getByLabelText('Email'), 'ada');
  await fireEvent.press(screen.getByRole('button', { name: 'Email me a code' }));
  expect(screen.getByText('Enter your email address, like ada@example.com.')).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
});

it('sends a code to the tidied address and says where it went', async () => {
  await reachCodeStep();
  expect(send).toHaveBeenCalledWith('ada@example.com');
  expect(screen.getByText(/We sent a 6-digit code to ada@example.com/)).toBeTruthy();
  // Another code can't be asked for straight away.
  expect(screen.getByRole('button', { name: /Send a new code in \d+ seconds/ })).toBeDisabled();
});

it('a wrong code says so and keeps the person on the code step', async () => {
  verify.mockRejectedValue({ code: 'otp_expired' });
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '111111');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByText(/That code didn't work/)).toBeTruthy();
  expect(finishSignIn).not.toHaveBeenCalled();
});

it('a person with a name goes straight back to what they were doing', async () => {
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '123 456');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(finishSignIn).toHaveBeenCalledTimes(1));
  expect(verify).toHaveBeenCalledWith('ada@example.com', '123456');
});

it('a new person is asked for a first name first', async () => {
  firstName.mockResolvedValue('');
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByText("What's your first name?")).toBeTruthy();
  expect(finishSignIn).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByText('Enter your first name.')).toBeTruthy();

  await fireEvent.changeText(screen.getByLabelText(/^First name/), ' Ọlá ');
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(finishSignIn).toHaveBeenCalledTimes(1));
  expect(saveName).toHaveBeenCalledWith('user-1', 'Ọlá');
});

describe('the store reviewer, who cannot read our emails', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_REVIEW_EMAIL = 'Reviewer@homely.test';
  });
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_REVIEW_EMAIL;
  });
  async function type(email: string) {
    await render(<SignInScreen />, { wrapper: wrap });
    await fireEvent.changeText(screen.getByLabelText('Email'), email);
    await fireEvent.press(screen.getByRole('button', { name: 'Email me a code' }));
  }

  it('is asked for a password, and no code is sent', async () => {
    jest.mocked(signInWithPassword).mockResolvedValue('user-r');
    await type(' reviewer@homely.test');
    const box = await screen.findByLabelText('Password');
    expect(box.props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
    expect(send).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter the password.')).toBeTruthy();
    expect(signInWithPassword).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(/^Password/), ' abc-def ');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(finishSignIn).toHaveBeenCalledTimes(1));
    expect(signInWithPassword).toHaveBeenCalledWith('reviewer@homely.test', 'abc-def');
  });

  it('is told when the password is wrong, and can go back', async () => {
    jest.mocked(signInWithPassword).mockRejectedValue({ code: 'invalid_credentials' });
    await type('reviewer@homely.test');
    await fireEvent.changeText(await screen.findByLabelText('Password'), 'nope');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByText("That password didn't work. Check it, and try again."),
    ).toBeTruthy();
    expect(finishSignIn).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Use a different email' }));
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('is told to wait after too many tries, with nothing about codes', async () => {
    jest.mocked(signInWithPassword).mockRejectedValue({ code: 'over_request_rate_limit' });
    await type('reviewer@homely.test');
    await fireEvent.changeText(await screen.findByLabelText('Password'), 'nope');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Too many tries. Wait a while, then try again.')).toBeTruthy();
  });

  it('everyone else still gets a code', async () => {
    await type('ada@example.com');
    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });
});

it('offline says so in plain words', async () => {
  send.mockRejectedValue({ name: 'AuthRetryableFetchError', message: 'fetch failed: no route' });
  await render(<SignInScreen />, { wrapper: wrap });
  await fireEvent.changeText(screen.getByLabelText('Email'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Email me a code' }));
  expect(
    await screen.findByText("You're offline. Connect to the internet, then try again."),
  ).toBeTruthy();
});

it('a different email goes back to the first step', async () => {
  await reachCodeStep();
  await fireEvent.press(screen.getByRole('button', { name: 'Use a different email' }));
  expect(screen.getByLabelText('Email')).toBeTruthy();
});

it('closing does nothing on the person’s behalf', async () => {
  await render(<SignInScreen />, { wrapper: wrap });
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(cancelSignIn).toHaveBeenCalledTimes(1);
});

it('a new code can be sent once a minute has passed', async () => {
  jest.useFakeTimers();
  try {
    await reachCodeStep();
    await act(async () => jest.advanceTimersByTime(61_000));
    const resend = screen.getByRole('button', { name: 'Send a new code' });
    expect(resend).toBeEnabled();
    await fireEvent.press(resend);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  } finally {
    jest.useRealTimers();
  }
});

it('closing while the code is checked stays where the person was', async () => {
  let pass: (id: string) => void = () => {};
  verify.mockReturnValue(new Promise((resolve) => (pass = resolve)));
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await screen.unmount();
  await act(async () => pass('user-1'));
  expect(finishSignIn).not.toHaveBeenCalled();
});

it('a good code still signs in when the name cannot be read', async () => {
  firstName.mockRejectedValue({ message: 'Network request failed' });
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(finishSignIn).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/offline/)).toBeNull();
});

it('closing at the name step still finishes what the person started', async () => {
  firstName.mockResolvedValue('');
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByText("What's your first name?");
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(finishSignIn).toHaveBeenCalledTimes(1);
  expect(cancelSignIn).not.toHaveBeenCalled();
});

it('pressing Sign in twice checks the code once', async () => {
  verify.mockReturnValue(new Promise(() => {}));
  await reachCodeStep();
  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent(screen.getByLabelText('Code'), 'submitEditing');
  await fireEvent(screen.getByLabelText('Code'), 'submitEditing');
  expect(verify).toHaveBeenCalledTimes(1);
});

it('swiping the sheet away drops what the person started when not signed in', async () => {
  await render(<SignInScreen />, { wrapper: wrap });
  await screen.unmount();
  expect(settleSignIn).toHaveBeenCalledWith(false);
});

it('in the demo, says no real email was sent and opens the test inbox', async () => {
  mockServer = 'http://192.168.0.5:54321';
  await reachCodeStep();
  expect(screen.getByText(/no real email is sent/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Open the test inbox' }));
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('http://192.168.0.5:54324');
});

it('with a real server, the test inbox is never mentioned', async () => {
  await reachCodeStep();
  expect(screen.queryByText(/test inbox/)).toBeNull();
});

describe('the online demo', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_ONLINE_DEMO = 'true';
  });
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_ONLINE_DEMO;
  });

  it('lets a visitor in as a guest, with no email to give', async () => {
    jest.mocked(signInAsGuest).mockResolvedValue('guest-1');
    await render(<SignInScreen />, { wrapper: wrap });
    expect(screen.queryByLabelText('Email')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try it as a guest' }));
    await waitFor(() => expect(finishSignIn).toHaveBeenCalledTimes(1));
  });

  it('a busy network hears nothing about codes or emails', async () => {
    jest.mocked(signInAsGuest).mockRejectedValue({ code: 'over_request_rate_limit' });
    await render(<SignInScreen />, { wrapper: wrap });
    await fireEvent.press(screen.getByRole('button', { name: 'Try it as a guest' }));
    expect(await screen.findByText(/from your network. Try again in an hour/)).toBeTruthy();
  });

  it('says so when it does not work, and stays open', async () => {
    jest.mocked(signInAsGuest).mockRejectedValue({ code: 'anonymous_provider_disabled' });
    await render(<SignInScreen />, { wrapper: wrap });
    await fireEvent.press(screen.getByRole('button', { name: 'Try it as a guest' }));
    expect(await screen.findByText(/Signing in isn't working right now/)).toBeTruthy();
    expect(finishSignIn).not.toHaveBeenCalled();
  });
});

it('everywhere else, nobody is offered a guest account', async () => {
  await render(<SignInScreen />, { wrapper: wrap });
  expect(screen.queryByRole('button', { name: 'Try it as a guest' })).toBeNull();
});
