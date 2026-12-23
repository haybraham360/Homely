import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AccountScreen } from '../account/account-screen';
import { askToSignIn } from '../account/after-sign-in';
import { useSession } from '../account/session';
import { GalleryScreen } from '../dev-gallery/gallery-screen';
import { MessagesScreen } from '../messages/messages-screen';
import { SavedScreen } from '../saved/saved-screen';
import { TripsScreen } from '../trips/trips-screen';

jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { signOut: jest.fn(async () => ({ error: null })) } },
}));

const session = jest.mocked(useSession);

function withQueries(children: React.ReactNode) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}
const signedOut = { ready: true, session: null };
const signedIn = {
  ready: true,
  session: { user: { id: 'user-1', email: 'ada@example.com' } },
} as unknown as ReturnType<typeof useSession>;

beforeEach(() => {
  jest.clearAllMocks();
  session.mockReturnValue(signedOut);
});

describe('tab placeholder screens', () => {
  it('Saved uses the approved empty wording', async () => {
    await render(<SavedScreen />);
    expect(screen.getByRole('header', { name: 'Saved' })).toBeOnTheScreen();
    expect(screen.getByText(/Tap the heart on a stay to keep it here\./)).toBeOnTheScreen();
  });

  it('Trips and Messages invite people to sign in', async () => {
    await render(<TripsScreen />);
    expect(screen.getByRole('header', { name: 'Sign in to see your trips' })).toBeOnTheScreen();
    await render(<MessagesScreen />);
    expect(screen.getByRole('header', { name: 'Sign in to see your messages' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(askToSignIn).toHaveBeenCalledTimes(1);
  });

  it('Trips and Messages stop asking once signed in', async () => {
    session.mockReturnValue(signedIn);
    await render(<TripsScreen />);
    expect(screen.getByRole('header', { name: 'No trips yet' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    await render(<MessagesScreen />);
    expect(screen.getByRole('header', { name: 'No messages yet' })).toBeOnTheScreen();
  });

  it('Account invites sign in, and once signed in shows who and offers sign out', async () => {
    await render(withQueries(<AccountScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(askToSignIn).toHaveBeenCalledTimes(1);

    session.mockReturnValue(signedIn);
    await render(withQueries(<AccountScreen />));
    expect(screen.getByText('Signed in as ada@example.com')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    const { supabase } = jest.requireMock('@/lib/supabase');
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }));
  });

  it('Account links to the gallery in development', async () => {
    await render(withQueries(<AccountScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Component gallery' }));
    expect(router.push).toHaveBeenCalledWith('/gallery');
  });
});

describe('component gallery', () => {
  it('renders every section without crashing', async () => {
    await render(<GalleryScreen />);
    for (const title of [
      'Type',
      'Colours',
      'Buttons',
      'Search',
      'Sheets',
      'Stays',
      'Stay page parts',
      'Notices',
      'Inputs',
      'Empty, error and offline',
      'People and messages',
    ]) {
      expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
    }
  });

  it('has no unlabelled buttons', async () => {
    await render(<GalleryScreen />);
    for (const button of screen.getAllByRole('button')) {
      expect(button.props.accessibilityLabel).toEqual(expect.any(String));
      expect(button.props.accessibilityLabel.length).toBeGreaterThan(0);
    }
  });
});
