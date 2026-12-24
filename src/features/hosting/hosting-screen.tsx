// Hosting (docs/07): upcoming bookings, each stay's calendar, messages, and money due and paid.
// Hosts can't edit stays here.
import { useQuery } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayInLagos, type IsoDate } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { colors, hairline, minTouch, space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Notice } from '@/ui/notice';
import { Segmented } from '@/ui/segmented';
import { SupportButton } from '@/ui/link-buttons';
import { Text } from '@/ui/text';

import { fetchHosting, type HostingHome } from './api';
import { HostGate, NotLoaded, StaleNotice } from './host-gate';
import { hostingKeys } from './keys';
import {
  guestWords,
  moneyWords,
  statusWords,
  upcoming,
  whenWords,
  type Booking,
  type Stay,
} from './present';

type Tab = 'bookings' | 'calendar' | 'money';
const TABS: { value: Tab; label: string }[] = [
  { value: 'bookings', label: 'Bookings' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'money', label: 'Money' },
];

export function HostingScreen() {
  return (
    <HostGate title="Hosting" backTo="/account">
      {(userId) => <Home key={userId} userId={userId} />}
    </HostGate>
  );
}

/** Reads again each time the screen is opened: a booking may have come in. */
function useOnOpen(run: () => unknown) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useFocusEffect(
    useCallback(() => {
      void latest.current();
    }, []),
  );
}

function Home({ userId }: { userId: string }) {
  const [tab, setTab] = useState<Tab>('bookings');
  const insets = useSafeAreaInsets();
  const [pulled, setPulled] = useState(false);
  const home = useQuery({
    queryKey: hostingKeys.home(userId),
    queryFn: () => fetchHosting(userId),
  });
  const read = () => home.refetch({ cancelRefetch: false });
  useOnOpen(read);
  const paused = home.fetchStatus === 'paused';
  if (!home.data) {
    return (
      <NotLoaded what="bookings" paused={paused} failed={home.isError} retry={() => void read()} />
    );
  }

  const today = todayInLagos();
  const rows = rowsFor(tab, home.data, today);
  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.key ?? ''}
      renderItem={({ item }) => item}
      contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
      refreshing={pulled && home.isRefetching}
      onRefresh={() => {
        setPulled(true);
        void read().finally(() => setPulled(false));
      }}
      ListHeaderComponent={
        <View style={styles.header}>
          <Segmented label="What to show" options={TABS} value={tab} onChange={setTab} />
          {paused || home.isError ? (
            <StaleNotice paused={paused} retry={() => void read()} />
          ) : null}
          {tab === 'money' ? <Totals home={home.data} /> : null}
        </View>
      }
      ListEmptyComponent={<EmptyState {...EMPTY[tab]} />}
      ListFooterComponent={
        <View style={styles.footer}>
          <Button
            label="Messages"
            variant="quiet"
            icon="message-circle"
            onPress={() => router.dismissTo('/messages')}
          />
          <Text variant="small" color="soft">
            Need a change? Contact us.
          </Text>
          <SupportButton />
        </View>
      }
    />
  );
}

const EMPTY = {
  bookings: {
    icon: 'briefcase',
    title: 'No upcoming bookings',
    message: 'Bookings show here once a guest has paid.',
  },
  calendar: {
    icon: 'home',
    title: 'No stays yet',
    message: 'Your stays show here once we have added them.',
  },
  money: {
    icon: 'briefcase',
    title: 'No money yet',
    message: 'What you earn from each booking shows here.',
  },
} as const;

function rowsFor(tab: Tab, home: HostingHome, today: IsoDate): ReactElement[] {
  if (tab === 'calendar') return home.stays.map((s) => <StayRow key={s.id} stay={s} />);
  if (tab === 'bookings') {
    return upcoming(home.bookings, today).map((b) => (
      <BookingRow
        key={b.id}
        title={guestWords(b)}
        booking={b}
        lines={[whenWords(b, today), `Booking code ${b.code}`]}
      >
        {b.guest_phone ? <CallGuest booking={b} phone={b.guest_phone} today={today} /> : null}
      </BookingRow>
    ));
  }
  return home.bookings.map((b) => (
    <BookingRow
      key={b.id}
      title={moneyWords(b, today)}
      booking={b}
      lines={[`${guestWords(b)}. ${whenWords({ ...b, status: 'completed' }, today)}`]}
    />
  ));
}

function Totals({ home: { money } }: { home: HostingHome }) {
  return (
    <View style={styles.totals}>
      {[
        ['To be paid', money.due_kobo],
        ['Paid', money.paid_kobo],
      ].map(([label, kobo]) => (
        <View key={label} accessible style={styles.total}>
          <Text variant="small" color="soft">
            {label}
          </Text>
          <Text variant="heading" tabular>
            {formatNaira(Number(kobo))}
          </Text>
        </View>
      ))}
    </View>
  );
}

function BookingRow({
  title,
  booking,
  lines,
  children,
}: {
  title: string;
  booking: Booking;
  lines: string[];
  children?: ReactNode;
}) {
  // The button stays outside the words, or a screen reader couldn't reach it.
  return (
    <View style={[styles.row, styles.booking]}>
      <View accessible style={styles.words}>
        <Text variant="heading">{title}</Text>
        <Text color="soft">{booking.listing_title}</Text>
        {lines.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
      </View>
      {children}
    </View>
  );
}

function CallGuest({ booking, phone, today }: { booking: Booking; phone: string; today: IsoDate }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Button
        label={`Call ${booking.guest_first_name?.trim() || 'guest'}`}
        hint={`${booking.listing_title}, ${whenWords(booking, today)}`}
        icon="phone"
        variant="quiet"
        fullWidth
        onPress={() => {
          setFailed(false);
          Linking.openURL(`tel:${phone}`).catch(() => setFailed(true));
        }}
      />
      {failed ? (
        <Notice
          tone="error"
          selectable
          messages={`We couldn't start a call. The number is ${phone}.`}
        />
      ) : null}
    </>
  );
}

function StayRow({ stay }: { stay: Stay }) {
  const status = statusWords(stay);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[stay.title, stay.area, status].filter(Boolean).join(', ')}
      accessibilityHint="Block or open dates"
      onPress={() => router.push({ pathname: '/hosting/[id]', params: { id: stay.id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.words}>
        <Text variant="heading">{stay.title}</Text>
        {stay.area ? <Text color="soft">{stay.area}</Text> : null}
        {status ? <Text variant="bodyStrong">{status}</Text> : null}
      </View>
      <Icon name="chevron-right" color="soft" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { gap: space.l, marginBottom: space.s },
  footer: { gap: space.m, paddingTop: space.xl },
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: space.l },
  total: { flexGrow: 1, gap: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: minTouch,
    paddingVertical: space.l,
    borderBottomWidth: hairline,
    borderBottomColor: colors.pale,
  },
  booking: { flexDirection: 'column', alignItems: 'stretch' },
  pressed: { backgroundColor: colors.mist },
  words: { flexGrow: 1, flexShrink: 1, gap: space.xs },
});
