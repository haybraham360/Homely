// The Account tab when signed in (docs/07, Account; docs/10, Deleting an account).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import * as Linking from 'expo-linking';
import { Alert, type AlertButton } from 'react-native';

import { AccountScreen } from '../account/account-screen';
import { AccountError, deleteAccount, fetchProfile, saveName, signOut } from '../account/api';
import { useSession } from '../account/session';
import { clearRecent } from '../search/recent';

jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../search/recent', () => ({ clearRecent: jest.fn(async () => {}) }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('../account/api', () => ({
  ...jest.requireActual('../account/api'),
  fetchProfile: jest.fn(),
  saveName: jest.fn(),
  deleteAccount: jest.fn(),
  signOut: jest.fn(),
}));

const signedIn = {
  ready: true,
  session: { user: { id: 'user-1', email: 'ada@example.com' } },
} as unknown as ReturnType<typeof useSession>;

let client: QueryClient;
function wrap(children: ReactNode) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Presses the button with this text in the next Alert. */
function answerAlert(text: string) {
  return jest
    .spyOn(Alert, 'alert')
    .mockImplementation((_title, _message, buttons?: AlertButton[]) => {
      buttons?.find((b) => b.text === text)?.onPress?.();
    });
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  jest.mocked(useSession).mockReturnValue(signedIn);
  jest.mocked(fetchProfile).mockResolvedValue({ first_name: 'Ada', last_name: '', phone: null });
  jest.mocked(saveName).mockResolvedValue(undefined);
  jest.mocked(deleteAccount).mockResolvedValue(undefined);
  jest.mocked(signOut).mockResolvedValue(undefined);
});

it('shows the name, email and why a phone is asked for', async () => {
  await render(wrap(<AccountScreen />));
  expect(await screen.findByDisplayValue('Ada')).toBeOnTheScreen();
  expect(screen.getByText('ada@example.com')).toBeOnTheScreen();
  expect(screen.getByText(/Your host uses this if you can't find the place\./)).toBeOnTheScreen();
});

it('saves a changed name, and refuses an empty first name', async () => {
  await render(wrap(<AccountScreen />));
  const first = await screen.findByDisplayValue('Ada');
  expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled();

  await fireEvent.changeText(first, '  ');
  await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
  expect(screen.getByText('Enter your first name.')).toBeOnTheScreen();
  expect(saveName).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByLabelText(/^First name/), ' Adaeze ');
  await fireEvent.changeText(screen.getByLabelText(/^Last name/), 'Okafor');
  await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
  await waitFor(() => expect(saveName).toHaveBeenCalledWith('user-1', 'Adaeze', 'Okafor'));
  expect(await screen.findByText('Name saved.')).toBeOnTheScreen();
});

it('signs out on this phone', async () => {
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(signOut).toHaveBeenCalled());
});

it('asks before deleting, and keeping the account does nothing', async () => {
  const alert = answerAlert('Keep my account');
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete account' }));
  expect(alert).toHaveBeenCalledWith(
    'Delete your account?',
    expect.stringMatching(/can’t be undone/),
    expect.any(Array),
  );
  expect(deleteAccount).not.toHaveBeenCalled();
});

it('deleting signs out here too, clears what was shown, and says it is done', async () => {
  const alert = answerAlert('Delete account');
  const clear = jest.spyOn(client, 'clear');
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete account' }));
  await waitFor(() => expect(deleteAccount).toHaveBeenCalled());
  await waitFor(() => expect(signOut).toHaveBeenCalled());
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith(
      'Account deleted',
      'Your account and personal details have been removed.',
    ),
  );
  expect(clear).toHaveBeenCalled();
});

it.each([
  [
    'has_upcoming_booking',
    'You have a booked stay. Cancel it or wait until it has finished, then delete your account.',
  ],
  ['host_contact_support', /You host stays on Homely/],
  ['offline', "You're offline. Connect to the internet, then try again."],
] as const)('a refusal (%s) is shown in words and nothing else happens', async (code, words) => {
  answerAlert('Delete account');
  jest.mocked(deleteAccount).mockRejectedValue(new AccountError(code));
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete account' }));
  expect(await screen.findByText(words)).toBeOnTheScreen();
  expect(signOut).not.toHaveBeenCalled();
});

it('details that will not load offer to try again', async () => {
  jest.mocked(fetchProfile).mockRejectedValueOnce({ message: 'boom' });
  await render(wrap(<AccountScreen />));
  expect(
    await screen.findByText("Your details aren't loading right now. Try again in a minute."),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByDisplayValue('Ada')).toBeOnTheScreen();
});

it('does not say "Not added yet" about a phone it could not load', async () => {
  jest.mocked(fetchProfile).mockRejectedValueOnce({ message: 'boom' });
  await render(wrap(<AccountScreen />));
  await screen.findByText("Your details aren't loading right now. Try again in a minute.");
  expect(screen.queryByText(/Not added yet/)).toBeNull();
});

it('a delete it cannot confirm never claims nothing was deleted', async () => {
  answerAlert('Delete account');
  jest.mocked(deleteAccount).mockRejectedValue(new AccountError('unavailable'));
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete account' }));
  expect(
    await screen.findByText("We couldn't confirm your account was deleted. Try again in a minute."),
  ).toBeOnTheScreen();
  expect(screen.queryByText(/Nothing was deleted/)).toBeNull();
});

it('an ended sign-in signs out here, so signing in again is one tap away', async () => {
  const alert = answerAlert('Delete account');
  jest.mocked(deleteAccount).mockRejectedValue(new AccountError('not_signed_in'));
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete account' }));
  await waitFor(() => expect(signOut).toHaveBeenCalled());
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith(
      'Signed out',
      expect.stringMatching(/Sign in again to check/),
    ),
  );
});

it('deleting also forgets recent searches on this phone', async () => {
  answerAlert('Delete account');
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete account' }));
  await waitFor(() => expect(clearRecent).toHaveBeenCalled());
});

it('signing out forgets recent searches too', async () => {
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(clearRecent).toHaveBeenCalled());
});

it('a name that will not save says so', async () => {
  jest.mocked(saveName).mockRejectedValue({ message: 'boom' });
  await render(wrap(<AccountScreen />));
  await fireEvent.changeText(await screen.findByDisplayValue('Ada'), 'Adaeze');
  await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
  expect(
    await screen.findByText("Your name isn't saving right now. Try again in a minute."),
  ).toBeOnTheScreen();
});

it('a sign-out that fails says so', async () => {
  jest.mocked(signOut).mockRejectedValue({ message: 'boom' });
  await render(wrap(<AccountScreen />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  expect(
    await screen.findByText("Signing out isn't working right now. Try again in a minute."),
  ).toBeOnTheScreen();
});

it('a sign-in that cannot be renewed offline does not look signed out, and can sign out', async () => {
  jest.mocked(useSession).mockReturnValue({ ready: true, session: null, keptUserId: 'user-1' });
  await render(wrap(<AccountScreen />));
  expect(await screen.findByText("You're offline")).toBeOnTheScreen();
  expect(screen.queryByText('Sign in to manage your account')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(clearRecent).toHaveBeenCalled());
  expect(signOut).toHaveBeenCalled();
});

describe('help, terms and privacy', () => {
  const NAMES = [
    'EXPO_PUBLIC_SUPPORT_WHATSAPP',
    'EXPO_PUBLIC_TERMS_URL',
    'EXPO_PUBLIC_PRIVACY_URL',
  ] as const;
  afterEach(() => NAMES.forEach((name) => delete process.env[name]));

  it('shows nothing until they are set', async () => {
    await render(wrap(<AccountScreen />));
    await screen.findByDisplayValue('Ada');
    expect(screen.queryByText('Help')).toBeNull();
    expect(screen.queryByText('Privacy policy')).toBeNull();
  });

  it('opens each one, also signed out, and gives the number when WhatsApp is missing', async () => {
    process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP = '+234 801 234 5678';
    process.env.EXPO_PUBLIC_TERMS_URL = 'https://example.com/terms';
    process.env.EXPO_PUBLIC_PRIVACY_URL = 'https://example.com/privacy';
    jest.mocked(useSession).mockReturnValue({
      ready: true,
      session: null,
      keptUserId: null,
    } as unknown as ReturnType<typeof useSession>);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(wrap(<AccountScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Terms' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Privacy policy' }));
    expect(open.mock.calls.flat()).toEqual([
      'https://example.com/terms',
      'https://example.com/privacy',
    ]);
    open.mockRejectedValue(new Error('no app'));
    await fireEvent.press(screen.getByRole('button', { name: 'Contact support' }));
    expect(await screen.findByText(/Our number is \+2348012345678\./)).toBeOnTheScreen();
  });
});

it('a guest of the online demo is told what signing out does', async () => {
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: { user: { id: 'user-1', email: '', is_anonymous: true } },
  } as unknown as ReturnType<typeof useSession>);
  await render(wrap(<AccountScreen />));
  expect(screen.getByText(/signing out ends this account/)).toBeOnTheScreen();
  // Unlike everyone else, a guest can't sign back in, so one tap must not be enough.
  const asked = answerAlert('Stay signed in');
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  expect(asked.mock.calls[0]![1]).toMatch(/can't sign back in/);
  expect(signOut).not.toHaveBeenCalled();
});
