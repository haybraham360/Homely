import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Avatar } from '../avatar';
import { BookingBar } from '../booking-bar';
import { EmptyState } from '../empty-state';
import { Field } from '../field';
import { MessageBubble } from '../message-bubble';
import { Notice } from '../notice';
import { PriceBreakdown } from '../price-breakdown';
import { PricePin } from '../price-pin';
import { RequestBox } from '../request-box';
import { SearchBar } from '../search-bar';
import { Segmented } from '../segmented';
import { Stepper } from '../stepper';

describe('Notice', () => {
  it('announces errors as alerts, with words', async () => {
    await render(<Notice tone="error" title="Payment not received" messages="Try again." />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Payment not received/);
  });

  it('holds several notes in one box', async () => {
    await render(
      <Notice
        messages={[
          'Nothing matched exactly, so we raised the price limit to ₦180,000.',
          'Sallah dates depend on the moon.',
        ]}
      />,
    );
    expect(screen.getByText(/raised the price limit/)).toBeOnTheScreen();
    expect(screen.getByText(/depend on the moon/)).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('EmptyState', () => {
  it('has a heading and an action', async () => {
    const onPress = jest.fn();
    await render(
      <EmptyState
        title="You're offline."
        message="We'll load this when you're back."
        action={{ label: 'Try again', onPress }}
      />,
    );
    expect(screen.getByRole('header', { name: "You're offline." })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('Stepper', () => {
  it('stops at its limits', async () => {
    const onChange = jest.fn();
    await render(<Stepper label="Guests" value={1} min={1} max={2} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Fewer guests' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'More guests' }));
    expect(onChange).toHaveBeenLastCalledWith(2);
  });

  it('can be changed with screen reader swipes', async () => {
    const onChange = jest.fn();
    await render(
      <Stepper
        label="Guests"
        value={2}
        max={16}
        onChange={onChange}
        describe={(n) => `${n} guests`}
      />,
    );
    const adjustable = screen.getByRole('adjustable', { name: 'Guests' });
    expect(adjustable.props.accessibilityValue).toMatchObject({ text: '2 guests' });
    await fireEvent(adjustable, 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
    expect(onChange).toHaveBeenLastCalledWith(1);
  });
});

describe('Segmented', () => {
  it('is a radio group with one choice', async () => {
    const onChange = jest.fn();
    await render(
      <Segmented
        label="Price for"
        value="night"
        onChange={onChange}
        options={[
          { value: 'night', label: 'Per night' },
          { value: 'stay', label: 'Whole stay' },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Per night' }).props.accessibilityState).toMatchObject(
      {
        checked: true,
      },
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Whole stay' }));
    expect(onChange).toHaveBeenCalledWith('stay');
  });
});

describe('Field', () => {
  it('shows an error in words and tells screen readers', async () => {
    await render(<Field label="First name" error="Add your first name to continue." value="" />);
    expect(screen.getByText('Add your first name to continue.')).toBeOnTheScreen();
    expect(screen.getByLabelText('First name, Add your first name to continue.')).toBeOnTheScreen();
  });
});

describe('PriceBreakdown', () => {
  it('shows the lines and the total it was given, without adding up', async () => {
    await render(
      <PriceBreakdown
        lines={[
          { label: '₦135,000 × 2 nights', amountKobo: 27_000_000 },
          { label: 'Cleaning', amountKobo: 1_500_000 },
          { label: 'Homely service fee', amountKobo: 2_850_000 },
        ]}
        totalKobo={31_350_000}
      />,
    );
    expect(screen.getByLabelText('Total, ₦313,500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Cleaning, ₦15,000')).toBeOnTheScreen();
  });
});

describe('PricePin', () => {
  it('draws the short price and leaves the words to the map marker', async () => {
    await render(<PricePin priceKobo={13_500_000} selected />);
    expect(screen.getByText('₦135k', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('MessageBubble', () => {
  it('keeps a failed message with Try again', async () => {
    const onRetry = jest.fn();
    await render(
      <MessageBubble
        text="Is there parking?"
        mine
        time="14:05"
        status="failed"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('Is there parking?')).toBeOnTheScreen();
    expect(screen.getByLabelText('You said: Is there parking?. Not sent')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('RequestBox', () => {
  it('cannot search while empty or only spaces', async () => {
    const onSubmit = jest.fn();
    const { rerender } = await render(
      <RequestBox
        label="Where do you want to stay?"
        value="   "
        onChangeText={() => {}}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
    await rerender(
      <RequestBox
        label="Where do you want to stay?"
        value="Studio in Yaba"
        onChangeText={() => {}}
        onSubmit={onSubmit}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('SearchBar', () => {
  it('is a button with the prompt as its name', async () => {
    const onPress = jest.fn();
    await render(<SearchBar onPress={onPress} example="Quiet 2-bed in Lekki, constant light" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Where do you want to stay?' }));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('BookingBar', () => {
  it('reads price and caption together, and names the action', async () => {
    const onAction = jest.fn();
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 800 },
          insets: { top: 0, left: 0, right: 0, bottom: 34 },
        }}
      >
        <BookingBar
          price="₦313,500"
          caption="2 nights, all fees included"
          actionLabel="Book 25–27 Dec"
          onAction={onAction}
        />
      </SafeAreaProvider>,
    );
    expect(screen.getByLabelText('₦313,500, 2 nights, all fees included')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Book 25–27 Dec' }));
    expect(onAction).toHaveBeenCalled();
  });
});

describe('Avatar', () => {
  it('shows the first letter, including Yoruba letters', async () => {
    await render(<Avatar name="ṣadé" />);
    expect(screen.getByText('Ṣ')).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: 'ṣadé' })).toBeOnTheScreen();
  });
});

describe('Avatar with a decomposed name', () => {
  it('keeps the tone mark on the first letter', async () => {
    await render(<Avatar name={'S\u0323ade'} />);
    expect(screen.getByText('Ṣ')).toBeOnTheScreen();
  });
});

describe('Avatar with a tone-marked first letter', () => {
  it('keeps both marks on Ẹ̀', async () => {
    await render(<Avatar name="ẹ̀gbá" />);
    expect(screen.getByText('Ẹ̀')).toBeOnTheScreen();
  });
});
