import { act, render, screen } from '@testing-library/react-native';

import { Opening } from '../opening';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('shows the logo page, then says it is done once', async () => {
  const onDone = jest.fn();
  await render(<Opening onDone={onDone} />);
  expect(screen.getByLabelText('Homely')).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTime(2000));
  expect(onDone).toHaveBeenCalledTimes(1);
});
