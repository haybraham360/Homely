// Trips (docs/07): upcoming, past and cancelled. Confirmed trips also open with no network.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { formatDateRange, todayInLagos, type IsoDate } from '@/lib/dates';
import { colors, hairline, space } from '@/theme';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { NoConnection } from '@/ui/no-connection';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Segmented } from '@/ui/segmented';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';

import { useTrips, viewerOf, type Viewer } from './hooks';
import { guestsWords, rowNote, tripsIn, type Trip, type TripTab } from './present';

export function TripsScreen() {
  const state = useSession();
  const viewer = viewerOf(state);
  return (
    <Screen title="Trips" scroll={false}>
      {viewer ? (
        <TripList key={viewer.userId} viewer={viewer} />
      ) : !state.ready ? (
        <Loading />
      ) : (
        <ScrollView>
          <EmptyState
            icon="briefcase"
            title="Sign in to see your trips"
            message="Your bookings show here once you're signed in."
            action={{ label: 'Sign in', onPress: () => askToSignIn() }}
          />
        </ScrollView>
      )}
    </Screen>
  );
}

function Loading() {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your trips">
      <Skeleton height={96} />
    </View>
  );
}

const TABS: { value: TripTab; label: string }[] = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'cancelled', label: 'Cancelled' },
];
const EMPTY: Record<TripTab, { title: string; message: string }> = {
  upcoming: { title: 'No trips yet', message: 'Stays you book show here.' },
  past: { title: 'No past trips', message: 'Stays show here after you check out.' },
  cancelled: {
    title: 'No cancelled trips',
    message: 'Cancelled stays and their refunds show here.',
  },
};

// The phone keeps only confirmed trips still to come, so it can't say the others don't exist.
const NOT_KEPT: Record<TripTab, { title: string; message: string }> = {
  upcoming: {
    title: 'No trips saved on this phone',
    message: 'Connect to the internet to see all your trips.',
  },
  past: { title: 'No connection', message: 'Connect to the internet to see your past trips.' },
  cancelled: {
    title: 'No connection',
    message: 'Connect to the internet to see your cancelled trips and refunds.',
  },
};

function TripList({ viewer }: { viewer: Viewer }) {
  const [tab, setTab] = useState<TripTab>('upcoming');
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const [pulled, setPulled] = useState(false);
  const { trips, fromPhone, loading, offline, failed, refreshing, refetch } = useTrips(viewer);

  // Each time the tab opens: drop holds that have ended, and read how refunds are going.
  const latest = useRef(refetch);
  useEffect(() => {
    latest.current = refetch;
  });
  useFocusEffect(
    useCallback(() => {
      setOpenedAt(Date.now());
      void latest.current();
    }, []),
  );

  if (!trips) {
    if (loading || !(offline || failed)) return <Loading />;
    return offline ? (
      <NoConnection />
    ) : (
      <ScrollView>
        <EmptyState
          icon="alert-circle"
          title="We couldn't load your trips"
          message="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void refetch() }}
        />
      </ScrollView>
    );
  }

  const today = todayInLagos();
  return (
    <FlatList
      data={tripsIn(trips, tab, today, openedAt)}
      keyExtractor={(t) => t.id}
      contentContainerStyle={styles.list}
      onRefresh={() => {
        setPulled(true);
        void refetch().finally(() => setPulled(false));
      }}
      refreshing={pulled && refreshing}
      ListHeaderComponent={
        <View style={styles.header}>
          <Segmented label="Which trips" options={TABS} value={tab} onChange={setTab} />
          {offline || failed ? (
            <Notice
              tone="warning"
              messages={
                fromPhone
                  ? 'Showing the upcoming trips saved on this phone.'
                  : "We couldn't refresh your trips. This is what we last loaded."
              }
              action={offline ? undefined : { label: 'Try again', onPress: () => void refetch() }}
            />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <Loading />
        ) : fromPhone ? (
          <EmptyState icon="wifi-off" {...NOT_KEPT[tab]} />
        ) : (
          <EmptyState icon="briefcase" {...EMPTY[tab]} />
        )
      }
      renderItem={({ item }) => <TripRow trip={item} today={today} />}
    />
  );
}

function TripRow({ trip, today }: { trip: Trip; today: IsoDate }) {
  const title = trip.stay?.title ?? 'Your stay';
  const dates = `${formatDateRange(trip.check_in, trip.check_out, today)} · ${guestsWords(trip.guests)}`;
  const note = rowNote(trip);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, trip.stay?.area, dates, note].filter(Boolean).join(', ')}
      onPress={() => router.push({ pathname: '/trip/[id]', params: { id: trip.id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.words}>
        <Text variant="heading">{title}</Text>
        {trip.stay ? <Text color="soft">{trip.stay.area}</Text> : null}
        <Text>{dates}</Text>
        {note ? <Text variant="bodyStrong">{note}</Text> : null}
      </View>
      <Icon name="chevron-right" color="soft" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.m, paddingBottom: space.xl },
  header: { gap: space.m, marginBottom: space.s },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.l,
    borderBottomWidth: hairline,
    borderBottomColor: colors.pale,
  },
  pressed: { backgroundColor: colors.mist },
  words: { flex: 1, gap: space.xs },
});
