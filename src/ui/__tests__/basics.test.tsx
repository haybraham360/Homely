import { fireEvent, render, screen } from '@testing-library/react-native';

import { Button } from '../button';
import { IconButton } from '../icon-button';
import { Text } from '../text';

describe('Text', () => {
  it('uses the named style and token colour', async () => {
    await render(
      <Text variant="title" color="indigo">
        Ṣadé, Ọlá, Ẹ̀gbá
      </Text>,
    );
    expect(screen.getByText('Ṣadé, Ọlá, Ẹ̀gbá')).toHaveStyle({
      fontFamily: 'Anybody_600SemiBold',
      fontSize: 24,
      color: '#17255A',
    });
  });

  it('lines up digits when asked', async () => {
    await render(<Text tabular>₦313,500</Text>);
    expect(screen.getByText('₦313,500')).toHaveStyle({ fontVariant: ['tabular-nums'] });
  });

  it('lets body text grow without limit, but caps the big display text', async () => {
    await render(
      <>
        <Text>Body</Text>
        <Text variant="question">Question</Text>
      </>,
    );
    expect(screen.getByText('Body').props.maxFontSizeMultiplier).toBeUndefined();
    expect(screen.getByText('Question').props.maxFontSizeMultiplier).toBe(1.6);
  });
});

describe('Button', () => {
  it('is a button named by its label, and calls onPress', async () => {
    const onPress = jest.fn();
    await render(<Button label="Show 3 stays" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Show 3 stays' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('cannot be pressed while disabled', async () => {
    const onPress = jest.fn();
    await render(<Button label="Search" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Search' });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('keeps its name while loading, says it is busy, and cannot be pressed twice', async () => {
    const onPress = jest.fn();
    await render(<Button label="Pay ₦313,500 with Paystack" onPress={onPress} loading />);
    const button = screen.getByRole('button', { name: 'Pay ₦313,500 with Paystack' });
    expect(button).toBeBusy();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('IconButton', () => {
  it('needs a label and reports toggle state', async () => {
    const onPress = jest.fn();
    await render(
      <IconButton icon="heart" label="Save this stay" onPress={onPress} selected={false} />,
    );
    const heart = screen.getByRole('togglebutton', { name: 'Save this stay' });
    expect(heart.props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(heart);
    expect(onPress).toHaveBeenCalled();
  });

  it('has a touch area of at least 48 even when drawn smaller', async () => {
    await render(<IconButton icon="x" label="Close" onPress={() => {}} size={28} />);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveStyle({
      minWidth: 48,
      minHeight: 48,
    });
  });
});
