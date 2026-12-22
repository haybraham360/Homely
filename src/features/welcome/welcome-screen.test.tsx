import { render, screen } from '@testing-library/react-native';

import { WelcomeScreen } from './welcome-screen';

describe('WelcomeScreen', () => {
  it('shows the app name as a heading', async () => {
    await render(<WelcomeScreen />);
    expect(screen.getByRole('header', { name: 'Homely' })).toBeOnTheScreen();
  });
});
