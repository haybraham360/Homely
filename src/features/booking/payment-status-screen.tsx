// Payment status (docs/07): opens on return from Paystack, and from homely://trip/{id}.
// Reads the booking every 2 seconds for a minute, and every 6 seconds asks the server to read the
// payment back from Paystack (check-payment), so it ends right even if the webhook never comes.
// Then it says it's safe to leave. The app itself never decides that a payment happened.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { PushOffer } from '@/features/notifications/push-offer';
import { tripKeys } from '@/features/trips/keys';
import { formatDateRange, todayInLagos } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { isOnlineDemo } from '@/lib/online-demo';
import { colors, space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { IconButton } from '@/ui/icon-button';
import { SupportButton } from '@/ui/link-buttons';
import { Notice } from '@/ui/notice';
import { NoConnection } from '@/ui/no-connection';
import { Screen } from '@/ui/screen';
import { Loading, Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { BookError, checkPayment, startBooking, type BookingView } from './api';
import { openPayPage } from './open-pay-page';
import { useBooking } from './hooks';
import {
  bookErrorWords,
  holdLine,
  holdMinutesLeft,
  payHint,
  paymentState,
  statusWords,
  type BookErrorCode,
} from './present';

export const CHECK_FOR_MS = 60_000;
export const ASK_PAYSTACK_EVERY_MS = 6_000;
const CLOCK_TICK_MS = 15_000;

function goTrips() {
  router.replace('/trips');
}

const close = <IconButton icon="x" label="Close" onPress={goTrips} />;

export function PaymentStatusScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { ready, session, keptUserId } = useSession();
  if (!ready) {
    return (
      <Screen header={close}>
        <Loading what="your booking" height={160} />
      </Screen>
    );
  }
  if (!session && keptUserId) {
    return (
      <Screen title="Your booking" header={close}>
        <NoConnection message="You're offline. If you paid, your payment is safe. We'll show your booking when you're back." />
      </Screen>
    );
  }
  if (!session) {
    return (
      <Screen title="Your booking" header={close}>
        <EmptyState
          icon="user"
          title="Sign in to see this booking"
          message="Sign in with the account you booked with."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      </Screen>
    );
  }
  if (!id) {
    return (
      <Screen title="Your booking" header={close}>
        <EmptyState
          icon="alert-circle"
          title="Booking not found"
          message="See your bookings in Trips."
          action={{ label: 'See your trips', onPress: goTrips }}
        />
      </Screen>
    );
  }
  return <Status id={id} userId={session.user.id} />;
}

function Status({ id, userId }: { id: string; userId: string }) {
  // Each round checks for a minute. "Try again" and "Check again" start a new round.
  const [round, setRound] = useState(0);
  const [checking, setChecking] = useState(true);
  const booking = useBooking(id, checking);
  // The clock is read in effects, not while drawing: ticks every 15 seconds and on each read.
  const [clock, setClock] = useState(() => Date.now());
  const now = Math.max(clock, booking.dataUpdatedAt);
  const state = booking.data ? paymentState(booking.data, now) : null;
  // A started payment may still arrive after the hold's time: keep asking Paystack about it.
  const pending = booking.data?.payments.some((p) => p.status === 'initialized') ?? false;
  const asking = state === null || state === 'waiting' || (state === 'hold_ended' && pending);

  useEffect(() => {
    const tick = setInterval(() => setClock(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    const stop = setTimeout(() => setChecking(false), CHECK_FOR_MS);
    return () => clearTimeout(stop);
  }, [round]);

  useEffect(() => {
    if (!checking || !asking) return;
    void checkPayment(id);
    const ask = setInterval(() => void checkPayment(id), ASK_PAYSTACK_EVERY_MS);
    return () => clearInterval(ask);
  }, [id, checking, asking, round]);

  // Trips must show the new state (booked, refunded) when the person goes there next.
  const queryClient = useQueryClient();
  useEffect(() => {
    if (state) void queryClient.invalidateQueries({ queryKey: tripKeys.all });
  }, [state, queryClient]);

  const [problem, setProblem] = useState<BookErrorCode | null>(null);
  const retry = useMutation({
    networkMode: 'always',
    mutationFn: async (b: BookingView) => {
      // The same guest, stay, dates and guests: create_booking() finds the same hold.
      const started = await startBooking({
        listing_id: b.listing_id,
        check_in: b.check_in,
        check_out: b.check_out,
        guests: b.guests,
        expected_total_kobo: b.total_kobo,
      });
      await openPayPage(started.authorization_url, started.booking_id);
      return started.booking_id;
    },
  });

  function checkAgain() {
    setProblem(null);
    setChecking(true);
    setRound((r) => r + 1);
    void booking.refetch();
  }

  function tryAgain(b: BookingView) {
    if (retry.isPending) return;
    setProblem(null);
    retry.mutate(b, {
      // If the hold had just ended, the server made a new booking: watch that one.
      onSuccess: (bookingId) =>
        bookingId === id
          ? checkAgain()
          : router.replace({ pathname: '/trip/[id]', params: { id: bookingId, from: 'payment' } }),
      onError: (e) => setProblem(e instanceof BookError ? e.code : 'payment_unavailable'),
    });
  }

  const words = booking.data
    ? statusWords(state!, {
        totalKobo: booking.data.total_kobo,
        refundKobo: booking.data.refunds.reduce((sum, r) => sum + r.amount_kobo, 0),
        stillChecking: checking,
        paymentStarted: pending,
      })
    : null;
  useAnnounce(words ? `${words.title}. ${words.body}` : undefined);

  if (booking.isPending) {
    if (booking.fetchStatus === 'paused') {
      return (
        <Screen title="Your booking" header={close}>
          <EmptyState
            icon="wifi-off"
            title="No connection"
            message="You're offline. We'll load this when you're back. If you paid, your payment is safe."
          />
        </Screen>
      );
    }
    return (
      <Screen title="Your booking" header={close}>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your booking">
          <Skeleton height={24} />
          <Skeleton height={120} />
        </View>
      </Screen>
    );
  }
  // A failed poll keeps what was loaded; only a first load that fails shows this.
  if (booking.isError && !booking.data) {
    return (
      <Screen title="Your booking" header={close}>
        <Notice
          tone="error"
          messages="We couldn't load your booking. If you paid, your payment is safe. Check your connection and try again."
          action={{ label: 'Try again', onPress: checkAgain }}
        />
      </Screen>
    );
  }
  if (!booking.data || !words || !state) {
    return (
      <Screen title="Your booking" header={close}>
        <EmptyState
          icon="alert-circle"
          title="Booking not found"
          message="See your bookings in Trips."
          action={{ label: 'See your trips', onPress: goTrips }}
        />
      </Screen>
    );
  }

  const b = booking.data;
  const today = todayInLagos();
  const minutesLeft = holdMinutesLeft(b.hold_expires_at, now);
  const guests = b.guests === 1 ? '1 guest' : `${b.guests} guests`;

  return (
    <Screen title={words.title} header={close}>
      <View style={styles.section}>
        {state === 'confirmed' ? (
          <View style={styles.row}>
            <Icon name="check-circle" color="success" />
            <Text variant="bodyStrong" color="success">
              Booked
            </Text>
          </View>
        ) : null}
        {checking && asking ? (
          <View style={styles.row}>
            <ActivityIndicator color={colors.indigo} accessibilityLabel="Checking" />
            <Text color="soft">
              {isOnlineDemo() ? 'Checking your payment' : 'Checking with Paystack'}
            </Text>
          </View>
        ) : null}
        <Text>{words.body}</Text>
        {state === 'waiting' && minutesLeft > 0 ? (
          <Text color="soft">{holdLine(minutesLeft)}</Text>
        ) : null}
      </View>

      <View style={styles.card} accessible>
        {b.listing ? <Text variant="bodyStrong">{b.listing.title}</Text> : null}
        <Text>{`${formatDateRange(b.check_in, b.check_out, today)} · ${guests}`}</Text>
        <Text tabular>{`Total ${formatNaira(b.total_kobo)}`}</Text>
        {state === 'confirmed' ? <Text>{`Booking code ${b.code}`}</Text> : null}
      </View>

      {booking.fetchStatus === 'paused' ? (
        <Notice
          tone="warning"
          messages="You're offline. If you paid, your payment is safe. We'll check again when you're back."
        />
      ) : null}
      {problem ? <Notice tone="error" messages={bookErrorWords(problem)} /> : null}

      {state === 'confirmed' ? (
        <PushOffer
          userId={userId}
          why="Get a notification the day before your stay, and if anything changes."
        />
      ) : null}

      <View style={styles.actions}>
        {state === 'waiting' && !checking ? (
          <>
            {/* Not in the hold's last minute: the hold could end before paying starts. */}
            {minutesLeft > 1 ? (
              <Button
                label="Try again"
                onPress={() => tryAgain(b)}
                loading={retry.isPending}
                hint={`${payHint()} for the same dates`}
                fullWidth
              />
            ) : null}
            <Button label="Check again" variant="quiet" onPress={checkAgain} fullWidth />
          </>
        ) : null}
        {state === 'confirmed' || state === 'refunding' || state === 'cancelled' ? (
          <Button label="See your trips" onPress={goTrips} fullWidth />
        ) : null}
        {state === 'hold_ended' && pending && !checking ? (
          <Button label="Check again" variant="quiet" onPress={checkAgain} fullWidth />
        ) : null}
        {state === 'hold_ended' ? (
          <Button
            label="Back to the stay"
            onPress={() => router.replace({ pathname: '/stay/[id]', params: { id: b.listing_id } })}
            fullWidth
          />
        ) : null}
        {/* Someone who may have paid and has no booking needs a person, not another button. */}
        {state === 'refunding' || (!checking && asking && pending) ? (
          <SupportButton bookingCode={b.code} />
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.s, marginBottom: space.l },
  card: { gap: space.xs, marginBottom: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  actions: { gap: space.m },
});
