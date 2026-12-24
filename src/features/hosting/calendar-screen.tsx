// One stay's calendar (docs/07, Hosting): the host blocks nights guests can't book, and opens
// them again. Nights a guest has booked can't be chosen.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { compareDates, formatDate, formatDateRange, todayInLagos, type IsoDate } from '@/lib/dates';
import { colors, hairline, space } from '@/theme';
import { Button } from '@/ui/button';
import type { DateRange } from '@/ui/date-range';
import { DateRangePicker } from '@/ui/date-range-picker';
import { EmptyState } from '@/ui/empty-state';
import { Notice } from '@/ui/notice';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import {
  CALENDAR_DAYS,
  ChangeError,
  changeNights,
  fetchHosting,
  fetchNights,
  type Change,
} from './api';
import { HostGate, NotLoaded, StaleNotice } from './host-gate';
import { hostingKeys } from './keys';
import { changeErrorWords, chosenNights, nightsWords, type Nights } from './present';

const WORDS = {
  start: 'first night',
  end: 'open again from this day',
  inRange: 'chosen',
  unavailable: 'booked',
  marked: 'blocked',
};
function hintWords(from: IsoDate | undefined, restarted: boolean, today: IsoDate): string {
  if (!from) return 'Tap the first night, then the day guests can stay again.';
  const day = formatDate(from, today);
  return restarted
    ? `You can't choose across a booking. Starting again from ${day}. Now tap the day guests can stay again.`
    : `From ${day}. Now tap the day guests can stay again.`;
}

export function CalendarScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <HostGate title="Calendar" backTo="/hosting">
      {(userId) => <Loaded key={`${userId} ${id}`} userId={userId} stayId={id ?? ''} />}
    </HostGate>
  );
}

function Loaded({ userId, stayId }: { userId: string; stayId: string }) {
  const today = todayInLagos();
  const home = useQuery({
    queryKey: hostingKeys.home(userId),
    queryFn: () => fetchHosting(userId),
  });
  const stay = home.data?.stays.find((s) => s.id === stayId);
  const nights = useQuery({
    queryKey: hostingKeys.nights(userId, stayId, today),
    queryFn: () => fetchNights(stayId, today),
    enabled: stay !== undefined,
  });
  if (home.data && !stay && !home.isFetching) {
    return (
      <EmptyState
        icon="alert-circle"
        title="Stay not found"
        message="Go back to Hosting to see your stays."
      />
    );
  }
  if (!stay || !nights.data) {
    return (
      <NotLoaded
        what="calendar"
        paused={home.fetchStatus === 'paused' || nights.fetchStatus === 'paused'}
        failed={home.isError || nights.isError}
        retry={() => void (stay ? nights : home).refetch()}
      />
    );
  }
  return (
    <Calendar
      title={stay.title}
      nights={nights.data}
      today={today}
      stayId={stayId}
      nightsKey={hostingKeys.nights(userId, stayId, today)}
      stale={nights.fetchStatus === 'paused' ? 'paused' : nights.isError ? 'failed' : null}
      refetch={() => void nights.refetch()}
    />
  );
}

function Calendar({
  title,
  nights,
  today,
  stayId,
  nightsKey,
  stale,
  refetch,
}: {
  title: string;
  nights: Nights;
  today: string;
  stayId: string;
  nightsKey: readonly string[];
  stale: 'paused' | 'failed' | null;
  refetch: () => void;
}) {
  const client = useQueryClient();
  const [range, setRange] = useState<DateRange>({});
  const [done, setDone] = useState<string | undefined>();
  const [restarted, setRestarted] = useState(false);
  const insets = useSafeAreaInsets();
  const change = useMutation({
    mutationFn: (c: Change) => changeNights(stayId, c),
    // With no connection it fails now, instead of changing the calendar hours later.
    networkMode: 'always',
    onSuccess: (_ok, c) => {
      setRange({});
      const dates = formatDateRange(c.from, c.to, today);
      setDone(c.kind === 'block' ? `Blocked ${dates}.` : `Opened ${dates}.`);
    },
    onSettled: () => client.invalidateQueries({ queryKey: nightsKey }),
  });

  const { checkIn: from, checkOut: to } = range;
  const chosen = from && to ? chosenNights(from, to, nights.blocked) : null;
  const hint = done ?? hintWords(from, restarted, today);
  // The buttons come after a year of days, so say they are there.
  useAnnounce(
    chosen && from && to
      ? `${formatDateRange(from, to, today)} chosen. ${[
          chosen.open > 0 ? `Block ${nightsWords(chosen.open)}` : null,
          chosen.blocked > 0 ? `Open ${nightsWords(chosen.blocked)}` : null,
        ]
          .filter(Boolean)
          .join(' and ')} at the bottom of the screen.`
      : from || done
        ? hint
        : undefined,
  );
  const act = (kind: Change['kind']) => () => {
    if (from && to && !change.isPending) change.mutate({ kind, from, to });
  };

  return (
    <View style={styles.page}>
      <DateRangePicker
        header={
          <View style={styles.top}>
            <Text variant="heading">{title}</Text>
            <Text variant="small" color="soft">
              Dashed circle: blocked by you. Crossed out: booked, or a guest is paying now.
            </Text>
            {stale ? <StaleNotice paused={stale === 'paused'} retry={refetch} /> : null}
          </View>
        }
        value={range}
        onChange={(next) => {
          // While a change is being saved, a new choice would be wiped when it finishes.
          if (change.isPending) return;
          // A tap past a booking can't end the range, so it starts a new one.
          setRestarted(
            Boolean(
              from && !to && next.checkIn && !next.checkOut && compareDates(next.checkIn, from) > 0,
            ),
          );
          setRange(next);
          setDone(undefined);
          change.reset();
        }}
        today={today}
        unavailable={nights.booked}
        marked={nights.blocked}
        words={WORDS}
        maxNights={CALENDAR_DAYS}
      />
      <ScrollView
        style={styles.bar}
        contentContainerStyle={[styles.barContent, { paddingBottom: insets.bottom }]}
      >
        {change.error ? (
          <Notice
            tone="error"
            messages={changeErrorWords(
              change.error instanceof ChangeError ? change.error.code : 'unavailable',
            )}
          />
        ) : null}
        {chosen && from && to ? (
          <>
            <Text variant="bodyStrong">{formatDateRange(from, to, today)}</Text>
            {chosen.open > 0 ? (
              <Button
                label={`Block ${nightsWords(chosen.open)}`}
                onPress={act('block')}
                loading={change.isPending && change.variables.kind === 'block'}
                disabled={change.isPending}
              />
            ) : null}
            {chosen.blocked > 0 ? (
              <Button
                label={`Open ${nightsWords(chosen.blocked)}`}
                variant="quiet"
                onPress={act('open')}
                loading={change.isPending && change.variables.kind === 'open'}
                disabled={change.isPending}
              />
            ) : null}
          </>
        ) : (
          <Text>{hint}</Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: space.s },
  top: { gap: space.s, paddingHorizontal: space.m },
  // Never more than half the screen, so the days can always be reached with large text.
  bar: { flexGrow: 0, maxHeight: '50%', borderTopWidth: hairline, borderTopColor: colors.pale },
  barContent: { gap: space.s, paddingTop: space.m },
});
