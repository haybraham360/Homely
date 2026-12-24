import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { reportCrash } from '@/lib/crash';

import { CrashScreen } from '../crash/crash-screen';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@/lib/crash', () => ({ reportCrash: jest.fn(async () => {}) }));

it('says what to do, reports it, and never shows the error itself', async () => {
  const retry = jest.fn(async () => {});
  const error = new Error('secret detail');
  await render(<CrashScreen error={error} retry={retry} />);
  expect(reportCrash).toHaveBeenCalledWith(error);
  expect(screen.queryByText(/secret/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Go to Explore' }));
  expect(router.replace).toHaveBeenCalledWith('/');
});
