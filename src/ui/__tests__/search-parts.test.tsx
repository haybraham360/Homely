import { fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DateRangePicker } from '../date-range-picker';
import { EditorSheet } from '../editor-sheet';
import { ResultsSheet } from '../results-sheet';
import { SentenceBar, type SentencePiece } from '../sentence-bar';
import { StayCard, type StayCardData } from '../stay-card';
import { StayShelf } from '../stay-shelf';
import { Text } from '../text';

const pieces: SentencePiece[] = [
  { kind: 'part', key: 'vibes', text: 'Quiet', label: 'Mood' },
  { kind: 'text', text: ' ' },
  { kind: 'part', key: 'rooms', text: '2-bedroom', label: 'Rooms' },
  { kind: 'text', text: ' in ' },
  { kind: 'part', key: 'place', text: 'Lekki Phase\u00A01', label: 'Place' },
  { kind: 'text', text: ', under ' },
  { kind: 'part', key: 'price', text: '₦150,000 a night', label: 'Price' },
];

describe('SentenceBar', () => {
  it('makes each part one button with its full meaning', async () => {
    const onPressPart = jest.fn();
    await render(<SentenceBar pieces={pieces} onPressPart={onPressPart} onOpenAll={() => {}} />);
    const price = screen.getByRole('button', { name: 'Price, ₦150,000 a night' });
    await fireEvent.press(price);
    expect(onPressPart).toHaveBeenCalledWith('price');
    expect(screen.getByRole('button', { name: 'Place, Lekki Phase 1' })).toBeOnTheScreen();
  });

  it('gives screen readers one button per part, not one per word, plus Change search', async () => {
    await render(<SentenceBar pieces={pieces} onPressPart={() => {}} onOpenAll={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(5);
  });

  it('shrinks to words only on one line, with Change search as a screen reader action', async () => {
    const onOpenAll = jest.fn();
    await render(
      <SentenceBar pieces={pieces} onPressPart={() => {}} onOpenAll={onOpenAll} oneLine />,
    );
    expect(screen.queryByRole('button', { name: 'Change search' })).toBeNull();
    const price = screen.getByRole('button', { name: 'Price, ₦150,000 a night' });
    await fireEvent(price, 'accessibilityAction', { nativeEvent: { actionName: 'changeSearch' } });
    expect(onOpenAll).toHaveBeenCalled();
  });

  it('over the map shows only Change search', async () => {
    await render(
      <SentenceBar
        pieces={pieces}
        onPressPart={() => {}}
        onOpenAll={() => {}}
        onAdd={() => {}}
        compact
      />,
    );
    expect(screen.getByRole('button', { name: 'Change search' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Add to your search' })).toBeNull();
  });

  it('offers a Type a change button when the space around the parts can be tapped', async () => {
    const onPressBackground = jest.fn();
    await render(
      <SentenceBar
        pieces={pieces}
        onPressPart={() => {}}
        onOpenAll={() => {}}
        onPressBackground={onPressBackground}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Type a change' }));
    expect(onPressBackground).toHaveBeenCalled();
  });

  it('any word of a multi-word part changes that part', async () => {
    const onPressPart = jest.fn();
    await render(<SentenceBar pieces={pieces} onPressPart={onPressPart} onOpenAll={() => {}} />);
    await fireEvent.press(screen.getByText('night', { includeHiddenElements: true }));
    expect(onPressPart).toHaveBeenCalledWith('price');
  });

  it('offers Add and Change search when given', async () => {
    const onAdd = jest.fn();
    const onOpenAll = jest.fn();
    await render(
      <SentenceBar pieces={pieces} onPressPart={() => {}} onAdd={onAdd} onOpenAll={onOpenAll} />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Add to your search' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Change search' }));
    expect(onAdd).toHaveBeenCalled();
    expect(onOpenAll).toHaveBeenCalled();
  });
});

const stay: StayCardData = {
  id: 's1',
  title: 'Quiet two-bedroom off Admiralty Way',
  details: 'Lekki Phase 1. 24-hour power, pool, sleeps 4',
  photos: [{ uri: null }, { uri: null }],
  price: '₦313,500',
  priceCaption: 'for 2 nights, all fees included',
};

describe('StayCard', () => {
  it('reads as one link with the full total, and has a separate heart', async () => {
    const onPress = jest.fn();
    const onToggleSave = jest.fn();
    await render(<StayCard stay={stay} onPress={onPress} onToggleSave={onToggleSave} />);
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Quiet two-bedroom off Admiralty Way. Lekki Phase 1. 24-hour power, pool, sleeps 4. ₦313,500 for 2 nights, all fees included',
      }),
    );
    expect(onPress).toHaveBeenCalled();
    await fireEvent.press(
      screen.getByRole('togglebutton', { name: 'Save Quiet two-bedroom off Admiralty Way' }),
    );
    expect(onToggleSave).toHaveBeenCalled();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('says photo position to screen readers', async () => {
    await render(<StayCard stay={stay} onPress={() => {}} />);
    const photos = screen.getByRole('adjustable', {
      name: 'Photos of Quiet two-bedroom off Admiralty Way',
    });
    expect(photos.props.accessibilityValue).toEqual({ text: 'Photo 1 of 2' });
  });

  it('labels sample stays clearly', async () => {
    await render(<StayCard stay={{ ...stay, sample: true }} onPress={() => {}} />);
    expect(screen.getByRole('button', { name: /^Sample stay\. Quiet/ })).toBeOnTheScreen();
  });
});

describe('DateRangePicker', () => {
  it('picks check-in then check-out, and blocks past and taken days', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(
      <DateRangePicker
        value={{}}
        onChange={onChange}
        today="2026-12-22"
        unavailable={new Set(['2026-12-28'])}
        months={1}
      />,
    );
    expect(screen.getByRole('button', { name: 'Monday 21 December 2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Monday 28 December 2026, taken' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tuesday 22 December 2026, today' })).toBeEnabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Friday 25 December 2026' }));
    expect(onChange).toHaveBeenLastCalledWith({ checkIn: '2026-12-25' });

    await rerender(
      <DateRangePicker
        value={{ checkIn: '2026-12-25' }}
        onChange={onChange}
        today="2026-12-22"
        unavailable={new Set(['2026-12-28'])}
        months={1}
      />,
    );
    // Checking out on the morning of a taken night is fine, so it isn't read out as taken.
    await fireEvent.press(screen.getByRole('button', { name: 'Monday 28 December 2026' }));
    expect(onChange).toHaveBeenLastCalledWith({ checkIn: '2026-12-25', checkOut: '2026-12-28' });
  });
});

const insets = {
  frame: { x: 0, y: 0, width: 390, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe('EditorSheet', () => {
  it('shows only while open, with the count button and Remove', async () => {
    const onPrimary = jest.fn();
    const onRemove = jest.fn();
    const onClose = jest.fn();
    const sheet = (visible: boolean) => (
      <SafeAreaProvider initialMetrics={insets}>
        <EditorSheet
          visible={visible}
          onClose={onClose}
          title="Price"
          description="Before fees. The full total is shown on every stay."
          primaryLabel="Show 3 stays"
          onPrimary={onPrimary}
          removeLabel="Remove price limit"
          onRemove={onRemove}
        >
          <Text>Controls</Text>
        </EditorSheet>
      </SafeAreaProvider>
    );
    const { rerender } = await render(sheet(false));
    expect(screen.queryByText('Controls')).toBeNull();

    await rerender(sheet(true));
    expect(screen.getByRole('header', { name: 'Price' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Show 3 stays' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove price limit' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onPrimary).toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});

describe('ResultsSheet', () => {
  it('moves between heights with screen reader swipes', async () => {
    const onHeightChange = jest.fn();
    await render(
      <GestureHandlerRootView>
        <ResultsSheet title="3 stays in this area" height="half" onHeightChange={onHeightChange}>
          <Text>List</Text>
        </ResultsSheet>
      </GestureHandlerRootView>,
    );
    await fireEvent.layout(screen.getByTestId('results-sheet-area'), {
      x: 0,
      y: 0,
      width: 390,
      height: 800,
    });
    const handle = screen.getByRole('adjustable', { name: 'Results. 3 stays in this area' });
    expect(handle.props.accessibilityValue).toEqual({ text: 'Half open' });
    await fireEvent(handle, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onHeightChange).toHaveBeenLastCalledWith('full');
    await fireEvent(handle, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onHeightChange).toHaveBeenLastCalledWith('peek');
  });
});

describe('StayShelf', () => {
  it('keeps the row title a heading, with a separate Show all button', async () => {
    const onPressTitle = jest.fn();
    await render(
      <StayShelf
        title="Free this weekend in Lagos"
        caption="Totals for 25–27 Dec"
        stays={[stay]}
        onPressTitle={onPressTitle}
        onPressStay={() => {}}
      />,
    );
    expect(screen.getByRole('header', { name: 'Free this weekend in Lagos' })).toBeOnTheScreen();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Show all: Free this weekend in Lagos' }),
    );
    expect(onPressTitle).toHaveBeenCalled();
  });

  it('shows one still photo per card, so swiping moves the row', async () => {
    await render(
      <StayShelf title="Row" stays={[stay]} onPressTitle={() => {}} onPressStay={() => {}} />,
    );
    expect(screen.getByRole('image', { name: `Photo of ${stay.title}` })).toBeOnTheScreen();
    expect(screen.queryByRole('adjustable')).toBeNull();
  });
});
