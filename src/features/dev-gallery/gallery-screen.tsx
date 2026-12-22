// Development only: every shared component in every state, for checking the
// look, the largest text size and screen readers on a real phone.
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatDateRange, todayInLagos } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { colors, fonts, radius, space, textStyles, type TextVariant } from '@/theme';
import { Avatar } from '@/ui/avatar';
import { BookingBar } from '@/ui/booking-bar';
import { Button } from '@/ui/button';
import type { DateRange } from '@/ui/date-range';
import { DateRangePicker } from '@/ui/date-range-picker';
import { EditorSheet } from '@/ui/editor-sheet';
import { EmptyState } from '@/ui/empty-state';
import { FeatureRow } from '@/ui/feature-row';
import { Field } from '@/ui/field';
import { IconButton } from '@/ui/icon-button';
import { MapButton } from '@/ui/map-button';
import { MessageBubble } from '@/ui/message-bubble';
import { Notice } from '@/ui/notice';
import { PriceBreakdown } from '@/ui/price-breakdown';
import { PricePin } from '@/ui/price-pin';
import { RequestBox } from '@/ui/request-box';
import { ResultsSheet, type SheetHeight } from '@/ui/results-sheet';
import { Screen } from '@/ui/screen';
import { SearchBar } from '@/ui/search-bar';
import { Segmented } from '@/ui/segmented';
import { SentenceBar, type SentencePiece } from '@/ui/sentence-bar';
import { Skeleton, StayCardSkeleton } from '@/ui/skeleton';
import { StayCard, type StayCardData } from '@/ui/stay-card';
import { StayShelf } from '@/ui/stay-shelf';
import { Stepper } from '@/ui/stepper';
import { Text } from '@/ui/text';

const SAMPLE_TEXT = '₦135,000 · Ṣadé, Ọlá, Ẹ̀gbá';
const noop = () => {};

const pieces: SentencePiece[] = [
  { kind: 'part', key: 'vibes', text: 'Quiet', label: 'Mood' },
  { kind: 'text', text: ' ' },
  { kind: 'part', key: 'rooms', text: '2-bedroom', label: 'Rooms' },
  { kind: 'text', text: ' in ' },
  { kind: 'part', key: 'place', text: 'Lekki Phase\u00A01', label: 'Place' },
  { kind: 'text', text: ', ' },
  { kind: 'part', key: 'dates', text: '25–27\u00A0Dec', label: 'Dates' },
  { kind: 'text', text: ', under ' },
  { kind: 'part', key: 'price', text: '₦150,000 a night', label: 'Price' },
  { kind: 'text', text: ', with a ' },
  { kind: 'part', key: 'amenities', text: 'pool', label: 'Features' },
];

const stays: StayCardData[] = [
  {
    id: 'a',
    title: 'Quiet two-bedroom off Admiralty Way',
    details: 'Lekki Phase 1. 24-hour power, pool, sleeps 4',
    photos: [{ uri: null }, { uri: null }, { uri: null }],
    price: formatNaira(31_350_000),
    priceCaption: 'for 2 nights, all fees included',
  },
  {
    id: 'b',
    title: 'Rooftop pool, Ikate',
    details: '2 bedrooms, gym',
    photos: [{ uri: null }],
    price: formatNaira(35_750_000),
    priceCaption: 'total',
    saved: true,
  },
  {
    id: 'c',
    title: 'Work studio, VI',
    details: 'Studio, desk',
    photos: [{ uri: null }, { uri: null }],
    price: formatNaira(19_580_000),
    priceCaption: 'total',
    sample: true,
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Label({ children }: { children: string }) {
  return (
    <Text variant="smallStrong" color="soft">
      {children}
    </Text>
  );
}

export function GalleryScreen() {
  const today = todayInLagos();
  const [request, setRequest] = useState('');
  const [changed, setChanged] = useState<{ key: string; id: number } | undefined>();
  const [priceOpen, setPriceOpen] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  const [per, setPer] = useState<'night' | 'stay'>('night');
  const [guests, setGuests] = useState(2);
  const [range, setRange] = useState<DateRange>({});
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set(['b']));
  const [sheet, setSheet] = useState<SheetHeight>('half');
  const [pin, setPin] = useState('a');
  const [name, setName] = useState('');
  const [upTo, setUpTo] = useState('150000');
  const [email, setEmail] = useState('kemi@');

  const toggleSave = (id: string) =>
    setSaved((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const withSaved = stays.map((s) => ({ ...s, saved: saved.has(s.id) }));

  return (
    <Screen
      header={<IconButton icon="arrow-left" label="Back" onPress={() => router.back()} />}
      title="Component gallery"
    >
      <Notice messages="Development only. Real guests never see this screen." />

      <Section title="Type">
        <Label>Every style, with ₦ and Yoruba letters</Label>
        {(Object.keys(textStyles) as TextVariant[]).map((variant) => (
          <View key={variant} style={styles.stack}>
            <Label>{`${variant} (${textStyles[variant].fontSize}/${textStyles[variant].lineHeight})`}</Label>
            <Text variant={variant}>{SAMPLE_TEXT}</Text>
          </View>
        ))}
        <Label>Both fonts side by side</Label>
        <Text style={{ fontFamily: fonts.display }}>Anybody: {SAMPLE_TEXT}</Text>
        <Text style={{ fontFamily: fonts.regular }}>Reddit Sans: {SAMPLE_TEXT}</Text>
        <Text style={{ fontFamily: fonts.semibold }}>Reddit Sans SemiBold: {SAMPLE_TEXT}</Text>
        <Text style={{ fontFamily: fonts.bold }}>Reddit Sans Bold: {SAMPLE_TEXT}</Text>
        <Label>Tabular numbers line up</Label>
        <Text tabular>₦1,111,111</Text>
        <Text tabular>₦8,888,888</Text>
      </Section>

      <Section title="Colours">
        <View style={styles.swatches}>
          {(Object.keys(colors) as (keyof typeof colors)[]).map((key) => (
            <View key={key} style={styles.swatch}>
              <View style={[styles.chip, { backgroundColor: colors[key] }]} />
              <Text variant="small">{key}</Text>
            </View>
          ))}
        </View>
      </Section>

      <Section title="Buttons">
        <Button label="Book 25–27 Dec" onPress={noop} />
        <Button label="Change" onPress={noop} variant="quiet" />
        <Button label="Cancel booking" onPress={noop} variant="danger" />
        <Button label="Pay ₦313,500 with Paystack" onPress={noop} loading />
        <Button label="Search" onPress={noop} disabled />
        <Button label="Show 3 stays" onPress={noop} fullWidth icon="check" />
        <Label>Icon buttons: plain, floating, chosen, disabled</Label>
        <View style={styles.row}>
          <IconButton icon="share" label="Share" onPress={noop} />
          <IconButton
            icon="heart"
            label="Save"
            onPress={noop}
            variant="floating"
            selected={false}
          />
          <IconButton icon="heart" label="Saved" onPress={noop} variant="floating" selected />
          <IconButton icon="x" label="Close" onPress={noop} disabled />
          <IconButton icon="arrow-up" label="Search" onPress={noop} variant="solid" size={40} />
        </View>
      </Section>

      <Section title="Search">
        <SearchBar onPress={noop} example="“Quiet 2-bed in Lekki, constant light”" />
        <RequestBox
          label="Where do you want to stay?"
          placeholder="Where do you want to stay?"
          value={request}
          onChangeText={setRequest}
          onSubmit={() => setRequest('')}
        />
        <Label>Request box while searching</Label>
        <RequestBox
          label="Where do you want to stay?"
          value="Studio in Yaba for two nights"
          onChangeText={noop}
          onSubmit={noop}
          busy
        />
        <Label>Sentence bar. Tap a part to redraw its marker.</Label>
        <SentenceBar
          pieces={pieces}
          onPressPart={(key) => setChanged({ key, id: (changed?.id ?? 0) + 1 })}
          changed={changed}
          onPressBackground={noop}
          onAdd={noop}
          onOpenAll={noop}
        />
        <Label>Small, over the map</Label>
        <SentenceBar pieces={pieces} onPressPart={noop} onOpenAll={noop} compact />
        <Label>Shrunk to one line while scrolling</Label>
        <SentenceBar pieces={pieces} onPressPart={noop} onOpenAll={noop} oneLine />
      </Section>

      <Section title="Sheets">
        <Button label="Open the price editor" onPress={() => setPriceOpen(true)} variant="quiet" />
        <Button label="Open the dates editor" onPress={() => setDatesOpen(true)} variant="quiet" />
        <EditorSheet
          visible={priceOpen}
          onClose={() => setPriceOpen(false)}
          title="Price"
          description="Before fees. The full total is shown on every stay."
          primaryLabel="Show 3 stays"
          onPrimary={() => setPriceOpen(false)}
          removeLabel="Remove price limit"
          onRemove={() => setPriceOpen(false)}
        >
          <View style={styles.stack}>
            <Segmented
              label="Price for"
              value={per}
              onChange={setPer}
              options={[
                { value: 'night', label: 'Per night' },
                { value: 'stay', label: 'Whole stay' },
              ]}
            />
            <Field
              label="Up to, in naira"
              value={upTo}
              onChangeText={setUpTo}
              keyboardType="number-pad"
            />
          </View>
        </EditorSheet>
        <EditorSheet
          visible={datesOpen}
          onClose={() => setDatesOpen(false)}
          title="Dates"
          description={
            range.checkIn && range.checkOut
              ? formatDateRange(range.checkIn, range.checkOut, today)
              : range.checkIn
                ? 'Now pick your check-out day.'
                : 'Pick your check-in day.'
          }
          primaryLabel="Show 3 stays"
          primaryDisabled={!range.checkOut}
          onPrimary={() => setDatesOpen(false)}
          removeLabel="Remove dates"
          onRemove={() => {
            setRange({});
            setDatesOpen(false);
          }}
          snapPoints={['full']}
        >
          <DateRangePicker
            value={range}
            onChange={setRange}
            today={today}
            unavailable={new Set()}
          />
        </EditorSheet>
        <Label>Results over the map: three heights. Pins stand in for map markers.</Label>
        <View style={styles.fakeMap}>
          <View style={styles.pins}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quiet two-bedroom, ₦135,000 a night"
              accessibilityState={{ selected: pin === 'a' }}
              onPress={() => setPin('a')}
              hitSlop={10}
            >
              <PricePin priceKobo={13_500_000} selected={pin === 'a'} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Rooftop pool, ₦148,000 a night"
              accessibilityState={{ selected: pin === 'b' }}
              onPress={() => setPin('b')}
              hitSlop={10}
            >
              <PricePin priceKobo={14_800_000} selected={pin === 'b'} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lagoon view, ₦1,100,000 a night"
              accessibilityState={{ selected: pin === 'c' }}
              onPress={() => setPin('c')}
              hitSlop={10}
            >
              <PricePin priceKobo={110_000_000} selected={pin === 'c'} />
            </Pressable>
          </View>
          <ResultsSheet title="3 stays in this area" height={sheet} onHeightChange={setSheet}>
            <View style={styles.sheetBody}>
              <Text variant="small" color="soft">
                Locations are approximate until you book.
              </Text>
            </View>
          </ResultsSheet>
        </View>
        <MapButton onPress={noop} />
        <MapButton label="List" icon="list" onPress={noop} />
      </Section>

      <Section title="Stays">
        <StayCard stay={withSaved[0]!} onPress={noop} onToggleSave={() => toggleSave('a')} />
        <Label>Sample stay label (development only)</Label>
        <StayCard stay={withSaved[2]!} onPress={noop} onToggleSave={() => toggleSave('c')} />
        <Label>Loading</Label>
        <StayCardSkeleton />
      </Section>

      <View style={styles.bleed}>
        <StayShelf
          title="Free this weekend in Lagos"
          caption="Totals for 25–27 Dec"
          stays={withSaved}
          onPressTitle={noop}
          onPressStay={noop}
          onToggleSave={toggleSave}
        />
        <StayShelf
          title="Room for the whole family"
          stays={[]}
          loading
          onPressTitle={noop}
          onPressStay={noop}
        />
      </View>

      <Section title="Stay page parts">
        <FeatureRow
          icon="zap"
          title="24-hour power"
          detail="Grid, with an inverter and generator"
        />
        <FeatureRow icon="shield" title="24-hour security" />
        <FeatureRow icon="wifi" title="Wi-Fi" />
        <View style={styles.bar}>
          <BookingBar
            price="₦313,500"
            caption="2 nights, all fees included"
            actionLabel="Book 25–27 Dec"
            onAction={noop}
          />
        </View>
        <View style={styles.bar}>
          <BookingBar
            price="₦135,000"
            caption="a night"
            actionLabel="Choose dates"
            onAction={noop}
          />
        </View>
        <View style={styles.bar}>
          <BookingBar
            price="₦313,500"
            caption="2 nights, all fees included"
            actionLabel="Pay ₦313,500 with Paystack"
            note="When you tap pay, we hold these dates for 15 minutes."
            onAction={noop}
            loading
          />
        </View>
        <PriceBreakdown
          lines={[
            { label: '₦135,000 × 2 nights', amountKobo: 27_000_000 },
            { label: 'Cleaning', amountKobo: 1_500_000 },
            { label: 'Homely service fee', amountKobo: 2_850_000 },
          ]}
          totalKobo={31_350_000}
        />
      </Section>

      <Section title="Notices">
        <Notice messages="Nothing matched exactly, so we raised the price limit to ₦180,000." />
        <Notice
          messages={[
            'Nothing matched exactly, so we raised the price limit to ₦180,000.',
            'Sallah dates depend on the moon, so they may move by a day.',
          ]}
        />
        <Notice
          tone="warning"
          title="The price is now ₦320,000."
          messages="Check it before you pay."
        />
        <Notice
          tone="error"
          title="Someone just booked these dates."
          messages="Pick other dates to continue."
          action={{ label: 'Pick other dates', onPress: noop }}
        />
      </Section>

      <Section title="Inputs">
        <Field label="First name" value={name} onChangeText={setName} autoComplete="given-name" />
        <Field
          label="Phone number"
          hint="Your host uses this if you can't find the place."
          keyboardType="phone-pad"
        />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          error={email.includes('.') ? undefined : 'Check the email address and try again.'}
        />
        <Stepper
          label="Guests"
          value={guests}
          min={1}
          max={16}
          onChange={setGuests}
          describe={(n) => `${n} ${n === 1 ? 'guest' : 'guests'}`}
        />
        <Segmented
          label="Price for"
          value={per}
          onChange={setPer}
          options={[
            { value: 'night', label: 'Per night' },
            { value: 'stay', label: 'Whole stay' },
          ]}
        />
      </Section>

      <Section title="Empty, error and offline">
        <EmptyState
          icon="search"
          title="No stay matches all of this."
          message="Change one of the yellow parts."
        />
        <EmptyState
          icon="alert-circle"
          title="This didn't load."
          message="Check your connection and try again."
          action={{ label: 'Try again', onPress: noop }}
        />
        <EmptyState
          icon="wifi-off"
          title="You're offline."
          message="We'll load this when you're back."
          action={{ label: 'Try again', onPress: noop }}
        />
        <Label>Skeleton blocks</Label>
        <Skeleton height={20} width="60%" />
        <Skeleton height={44} width={44} round />
      </Section>

      <Section title="People and messages">
        <View style={styles.row}>
          <Avatar name="Ṣadé" />
          <Avatar name="Tobi" size={56} />
        </View>
        <Notice messages="Pay only through Homely. Never send money to a host directly." />
        <MessageBubble text="Hello, is there parking for one car?" mine time="14:05" />
        <MessageBubble
          text="Yes, there's a space inside the compound."
          mine={false}
          senderName="Tobi"
          time="14:07"
        />
        <MessageBubble text="Great, thank you." mine time="" status="sending" />
        <MessageBubble text="We arrive around 3pm." mine time="" status="failed" onRetry={noop} />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.m, paddingTop: space.xl },
  stack: { gap: space.s },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.m },
  swatch: { width: 90, gap: space.xs },
  chip: {
    height: 40,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.pale,
  },
  fakeMap: {
    height: 420,
    backgroundColor: colors.mist,
    borderRadius: radius.photo,
    overflow: 'hidden',
  },
  pins: { flexDirection: 'row', gap: space.m, padding: space.l, flexWrap: 'wrap' },
  sheetBody: { paddingHorizontal: space.xl },
  bleed: { marginHorizontal: -space.xl, gap: space.xxl, paddingTop: space.xl },
  bar: { marginHorizontal: -space.xl },
});
