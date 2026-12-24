// Saved stays. BUILD_PLAN Phase 6: "saving asks for one, then finishes the save".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';

import { Text } from '@/ui/text';

import { askToSignIn } from '../account/after-sign-in';
import { useSession } from '../account/session';
import { fetchSavedIds, fetchSavedStays, saveStay, SavedError, unsaveStay } from '../saved/api';
import { isSaved, useSaveToggle } from '../saved/hooks';
import { SavedScreen } from '../saved/saved-screen';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
}));
jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('../saved/api', () => ({
  ...jest.requireActual('../saved/api'),
  fetchSavedIds: jest.fn(),
  fetchSavedStays: jest.fn(),
  saveStay: jest.fn(),
  unsaveStay: jest.fn(),
}));

const session = jest.mocked(useSession);
const signedOut = { ready: true, session: null, keptUserId: null };
const signedIn = {
  ready: true,
  session: { user: { id: 'user-1' } },
} as unknown as ReturnType<typeof useSession>;

const ROW = {
  created_at: '2026-12-23T10:00:00Z',
  listing: {
    id: 'stay-1',
    title: 'Quiet two-bedroom off Admiralty Way',
    bedrooms: 2,
    max_guests: 4,
    nightly_price_kobo: 13_500_000,
    is_sample: false,
    area: { name: 'Lekki Phase 1' },
  },
};

let client: QueryClient;
function wrap(children: ReactNode) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** A bare heart, as on any stay card. */
function Heart({ id }: { id: string }) {
  const heart = useSaveToggle();
  return (
    <Text
      accessibilityRole="button"
      accessibilityLabel={isSaved(heart.savedIds, id) ? 'Saved' : 'Save'}
      onPress={() => heart.toggle(id, !isSaved(heart.savedIds, id))}
    >
      heart
    </Text>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  session.mockReturnValue(signedIn);
  jest.mocked(fetchSavedIds).mockResolvedValue(['stay-1']);
  jest.mocked(fetchSavedStays).mockResolvedValue([ROW]);
  jest.mocked(saveStay).mockResolvedValue(undefined);
  jest.mocked(unsaveStay).mockResolvedValue(undefined);
});

describe('signed in, but offline for hours', () => {
  const kept = { ready: true, session: null, keptUserId: 'user-1' };

  it('says there is no connection, not that nothing is saved', async () => {
    session.mockReturnValue(kept);
    await render(wrap(<SavedScreen />));
    expect(await screen.findByText('No connection')).toBeOnTheScreen();
    expect(screen.queryByText('No saved stays yet')).toBeNull();
  });

  it('a heart says so, and does not ask to sign in again', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    session.mockReturnValue(kept);
    await render(wrap(<Heart id="stay-9" />));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(alert).toHaveBeenCalledWith('Not saved', expect.stringMatching(/offline/));
    expect(askToSignIn).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

describe('the heart', () => {
  it('signed out, it asks for sign-in, then finishes the save', async () => {
    session.mockReturnValue(signedOut);
    await render(wrap(<Heart id="stay-9" />));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(saveStay).not.toHaveBeenCalled();
    expect(askToSignIn).toHaveBeenCalledWith(expect.any(Function));

    // Signing in runs what was asked for.
    jest.mocked(askToSignIn).mock.calls[0]?.[0]?.();
    await waitFor(() => expect(saveStay).toHaveBeenCalledWith('stay-9'));
  });

  it('signed in, it saves at once and shows as saved', async () => {
    jest.mocked(fetchSavedIds).mockResolvedValueOnce([]).mockResolvedValue(['stay-9']);
    await render(wrap(<Heart id="stay-9" />));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeOnTheScreen();
    expect(saveStay).toHaveBeenCalledWith('stay-9', 'user-1');
  });

  it('a failed save changes back and says so', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.mocked(fetchSavedIds).mockResolvedValue([]);
    jest.mocked(saveStay).mockRejectedValue(new SavedError('unavailable'));
    await render(wrap(<Heart id="stay-9" />));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Not saved',
        "Saving isn't working right now. Try again in a minute.",
      ),
    );
    expect(await screen.findByRole('button', { name: 'Save' })).toBeOnTheScreen();
  });
});

describe('the heart, with taps close together', () => {
  it('two quick taps reach the server in order, and the last one wins', async () => {
    const order: string[] = [];
    let finishSave: () => void = () => {};
    jest.mocked(fetchSavedIds).mockResolvedValue([]);
    jest
      .mocked(saveStay)
      .mockImplementation(
        () => new Promise<void>((resolve) => (finishSave = () => (order.push('save'), resolve()))),
      );
    jest.mocked(unsaveStay).mockImplementation(async () => void order.push('remove'));
    await render(wrap(<Heart id="stay-9" />));
    await screen.findByRole('button', { name: 'Save' });
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Saved' }));
    expect(unsaveStay).not.toHaveBeenCalled();
    finishSave();
    await waitFor(() => expect(order).toEqual(['save', 'remove']));
  });
});

describe('Saved tab', () => {
  it('a heart tapped before the saved list loads still removes, and the rest stay', async () => {
    jest.mocked(fetchSavedIds).mockReturnValue(new Promise(() => {}));
    jest
      .mocked(fetchSavedStays)
      .mockResolvedValue([
        ROW,
        { ...ROW, listing: { ...ROW.listing, id: 'stay-2', title: 'Garden studio in Yaba' } },
      ]);
    await render(wrap(<SavedScreen />));
    await screen.findByText('Garden studio in Yaba');
    await fireEvent.press(screen.getByRole('togglebutton', { name: /^Remove Quiet two-bedroom/ }));
    expect(unsaveStay).toHaveBeenCalledWith('stay-1', 'user-1');
    expect(saveStay).not.toHaveBeenCalled();
    expect(screen.queryByText('Quiet two-bedroom off Admiralty Way')).toBeNull();
    expect(screen.getByText('Garden studio in Yaba')).toBeOnTheScreen();
  });

  it('a removal that fails puts the stay back and says so', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.mocked(unsaveStay).mockRejectedValue(new SavedError('offline'));
    await render(wrap(<SavedScreen />));
    await fireEvent.press(
      await screen.findByRole('togglebutton', { name: /^Remove Quiet two-bedroom/ }),
    );
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Not removed',
        "You're offline. Connect to the internet, then try again.",
      ),
    );
    expect(await screen.findByText('Quiet two-bedroom off Admiralty Way')).toBeOnTheScreen();
  });

  it('a failed refresh keeps the list', async () => {
    await render(wrap(<SavedScreen />));
    await screen.findByText('Quiet two-bedroom off Admiralty Way');
    jest.mocked(fetchSavedStays).mockRejectedValue(new SavedError('unavailable'));
    await act(async () => {
      await client.refetchQueries();
    });
    expect(screen.getByText('Quiet two-bedroom off Admiralty Way')).toBeOnTheScreen();
    expect(
      await screen.findByText("Saved stays aren't loading right now. Try again in a minute."),
    ).toBeOnTheScreen();
  });

  it('signed out, invites sign in with the approved empty wording', async () => {
    session.mockReturnValue(signedOut);
    await render(wrap(<SavedScreen />));
    expect(screen.getByText(/Tap the heart on a stay to keep it here\./)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(askToSignIn).toHaveBeenCalled();
  });

  it('lists saved stays, opens one, and a heart tapped off removes it', async () => {
    await render(wrap(<SavedScreen />));
    const title = await screen.findByText('Quiet two-bedroom off Admiralty Way');
    expect(screen.getByText('Lekki Phase 1. 2 bedrooms, sleeps 4')).toBeOnTheScreen();
    await fireEvent.press(title);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/stay/[id]', params: { id: 'stay-1' } });

    // From now on the server has nothing saved.
    jest.mocked(fetchSavedIds).mockResolvedValue([]);
    jest.mocked(fetchSavedStays).mockResolvedValue([]);
    await fireEvent.press(screen.getByRole('togglebutton', { name: /^Remove Quiet two-bedroom/ }));
    expect(unsaveStay).toHaveBeenCalledWith('stay-1', 'user-1');
    expect(await screen.findByText('Tap the heart on a stay to keep it here.')).toBeOnTheScreen();
  });

  it('nothing saved shows the empty wording', async () => {
    jest.mocked(fetchSavedIds).mockResolvedValue([]);
    jest.mocked(fetchSavedStays).mockResolvedValue([]);
    await render(wrap(<SavedScreen />));
    expect(await screen.findByText('Tap the heart on a stay to keep it here.')).toBeOnTheScreen();
  });

  it('a stay no longer listed is left out', async () => {
    jest.mocked(fetchSavedStays).mockResolvedValue([{ ...ROW, listing: null }]);
    await render(wrap(<SavedScreen />));
    expect(await screen.findByText('Tap the heart on a stay to keep it here.')).toBeOnTheScreen();
  });

  it('a failed load offers to try again', async () => {
    jest.mocked(fetchSavedStays).mockRejectedValue(new SavedError('unavailable'));
    await render(wrap(<SavedScreen />));
    expect(
      await screen.findByText("Saved stays aren't loading right now. Try again in a minute."),
    ).toBeOnTheScreen();
    jest.mocked(fetchSavedStays).mockResolvedValue([ROW]);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Quiet two-bedroom off Admiralty Way')).toBeOnTheScreen();
  });
});
