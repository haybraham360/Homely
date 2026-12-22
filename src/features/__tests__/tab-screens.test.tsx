import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AccountScreen } from '../account/account-screen';
import { GalleryScreen } from '../dev-gallery/gallery-screen';
import { ExploreScreen } from '../explore/explore-screen';
import { MessagesScreen } from '../messages/messages-screen';
import { SavedScreen } from '../saved/saved-screen';
import { TripsScreen } from '../trips/trips-screen';

describe('tab placeholder screens', () => {
  it('Explore asks the question from the design', async () => {
    await render(<ExploreScreen />);
    expect(screen.getByRole('header', { name: 'Where do you want to stay?' })).toBeOnTheScreen();
    expect(
      screen.getByText("Type it the way you'd say it. English or Pidgin is fine."),
    ).toBeOnTheScreen();
  });

  it('Saved uses the approved empty wording', async () => {
    await render(<SavedScreen />);
    expect(screen.getByRole('header', { name: 'Saved' })).toBeOnTheScreen();
    expect(screen.getByText('Tap the heart on a stay to keep it here.')).toBeOnTheScreen();
  });

  it('Trips and Messages invite people to sign in', async () => {
    await render(<TripsScreen />);
    expect(screen.getByRole('header', { name: 'Sign in to see your trips' })).toBeOnTheScreen();
    await render(<MessagesScreen />);
    expect(screen.getByRole('header', { name: 'Sign in to see your messages' })).toBeOnTheScreen();
  });

  it('Account links to the gallery in development', async () => {
    await render(<AccountScreen />);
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
