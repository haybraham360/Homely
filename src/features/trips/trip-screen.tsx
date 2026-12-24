// One trip (docs/07): dates, booking code, exact address, arriving, price paid and cancelling.
// Coming back from Paystack, or for a hold not yet paid, it is the payment status screen instead.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View, type ScrollView } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { PaymentStatusScreen } from '@/features/booking/payment-status-screen';
import { MessageHost } from '@/features/messages/message-host';
import { priceLines } from '@/features/booking/present';
import { clock } from '@/features/stay/present';
import { formatDateRange, nightsBetween, todayInLagos } from '@/lib/dates';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { focusForReaders } from '@/ui/focus-for-readers';
import { EmptyState } from '@/ui/empty-state';
import { FeatureRow } from '@/ui/feature-row';
import { IconButton } from '@/ui/icon-button';
import { Notice } from '@/ui/notice';
import { PriceBreakdown } from '@/ui/price-breakdown';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { SupportButton } from '@/ui/link-buttons';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { cancelBooking, CancelError, previewCancel } from './api';
import { showCancelled, useTrips, viewerOf, type Viewer } from './hooks';
import {
  canCancel,
  cancelErrorWords,
  cancelOffer,
  extraWords,
  guestsWords,
  mapsUrl,
  refundWords,
  TOO_LATE,
  type Arrival,
  type CancelErrorCode,
  type Trip,
} from './present';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/trips');
}
const back = <IconButton icon="arrow-left" label="Back" onPress={goBack} />;

export function TripScreen() {
  const { id, from } = useLocalSearchParams<{ id?: string; from?: string }>();
  const state = useSession();
  const viewer = viewerOf(state);
  if (from === 'payment') return <PaymentStatusScreen />;
  if (!viewer && !state.ready) {
    return (
      <Screen title="Your trip" header={back}>
        <Loading />
      </Screen>
    );
  }
  if (!viewer) {
    return (
      <Screen title="Your trip" header={back}>
        <EmptyState
          icon="user"
          title="Sign in to see this trip"
          message="Sign in with the account you booked with."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      </Screen>
    );
  }
  return <LoadedTrip key={`${viewer.userId} ${id}`} id={id ?? ''} viewer={viewer} />;
}

function Loading() {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your trip">
      <Skeleton height={160} />
    </View>
  );
}

function LoadedTrip({ id, viewer }: { id: string; viewer: Viewer }) {
  const { trips, fromPhone, loading, offline, failed, refreshing, refetch } = useTrips(viewer);
  const trip = trips?.find((t) => t.id === id);

  // Once here to pay, stay here: that screen says the payment arrived.
  const [paying, setPaying] = useState(false);
  if (trip?.status === 'held' && !paying) setPaying(true);
  if (paying || trip?.status === 'held') return <PaymentStatusScreen />;
  if (trip) {
    return (
      <Details
        trip={trip}
        userId={viewer.userId}
        fromPhone={fromPhone}
        offline={offline}
        failed={failed}
        refetch={refetch}
      />
    );
  }

  const waiting = loading || refreshing || (!trips && !offline && !failed);
  return (
    <Screen title="Your trip" header={back}>
      {waiting ? (
        <Loading />
      ) : offline ? (
        <EmptyState
          icon="wifi-off"
          title="No connection"
          message="You're offline. We'll load this when you're back."
        />
      ) : failed ? (
        <EmptyState
          icon="alert-circle"
          title="We couldn't load this trip"
          message="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void refetch() }}
        />
      ) : (
        <EmptyState
          icon="alert-circle"
          title="Trip not found"
          message="See your bookings in Trips."
          action={{ label: 'See your trips', onPress: () => router.replace('/trips') }}
        />
      )}
    </Screen>
  );
}

type Problem = { code: CancelErrorCode; cancelling: boolean };

function Details({
  trip,
  userId,
  fromPhone,
  offline,
  failed,
  refetch,
}: {
  trip: Trip;
  userId: string;
  fromPhone: boolean;
  offline: boolean;
  failed: boolean;
  refetch: () => Promise<boolean>;
}) {
  const today = todayInLagos();
  const stale = offline || failed;
  const [problem, setProblem] = useState<Problem | null>(null);
  const reduceMotion = useReducedMotion();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const { stay, arrival } = trip;
  const refund = refundWords(trip);
  const extra = extraWords(trip);
  const off = trip.status === 'cancelled' || trip.status === 'expired';
  const offTitle = trip.status === 'cancelled' ? 'Booking cancelled' : 'Not booked';
  const offWords = refund ?? 'This booking is no longer active.';
  // Read aloud only when it changes while the page is open, not on opening a cancelled trip.
  const [wasOff] = useState(off);
  useAnnounce(off && !wasOff ? `${offTitle}. ${offWords}` : undefined);

  async function checkAgain() {
    if (await refetch()) setProblem(null);
  }

  const lost =
    problem?.cancelling && (problem.code === 'offline' || problem.code === 'unavailable');
  const cancellable = canCancel(trip, today);
  return (
    <Screen title={stay?.title ?? 'Your trip'} header={back} scrollRef={page}>
      {stale ? (
        <Notice
          tone="warning"
          messages="We couldn't refresh this trip. These are the details saved on this phone."
          action={offline ? undefined : { label: 'Try again', onPress: () => void refetch() }}
        />
      ) : null}
      {off ? <Notice title={offTitle} messages={offWords} /> : null}
      {extra ? <Notice title="Extra payment" messages={extra} /> : null}

      <View>
        {trip.status === 'confirmed' ? (
          <FeatureRow icon="check-circle" tone="success" title="Booked" />
        ) : null}
        <FeatureRow
          icon="calendar"
          title={formatDateRange(trip.check_in, trip.check_out, today)}
          detail={
            stay
              ? `Check in after ${clock(stay.check_in_time)}. Check out by ${clock(stay.check_out_time)}.`
              : undefined
          }
        />
        <FeatureRow icon="users" title={guestsWords(trip.guests)} />
        <FeatureRow icon="hash" title={`Booking code ${trip.code}`} />
      </View>

      {arrival ? (
        <Arriving arrival={arrival} host={stay?.host_first_name ?? 'your host'} />
      ) : trip.status === 'confirmed' ? (
        <>
          <Notice
            tone="warning"
            title="The address is missing"
            messages="Contact support before you travel, and give your booking code."
          />
          <SupportButton bookingCode={trip.code} />
        </>
      ) : null}

      {arrival || trip.status === 'confirmed' ? (
        <MessageHost listingId={trip.listing_id} host={stay?.host_first_name ?? 'your host'} />
      ) : null}

      <View style={styles.section}>
        <Text variant="heading" accessibilityRole="header">
          {trip.paid ? 'Price paid' : 'Price'}
        </Text>
        <PriceBreakdown
          lines={priceLines({ ...trip, nights: nightsBetween(trip.check_in, trip.check_out) })}
          totalKobo={trip.total_kobo}
        />
      </View>

      {problem && !off ? (
        <Notice
          tone="error"
          messages={cancelErrorWords(problem.code, problem.cancelling)}
          action={
            lost
              ? { label: 'Check again', onPress: () => void checkAgain() }
              : problem.code === 'not_signed_in'
                ? { label: 'Sign in', onPress: () => askToSignIn() }
                : undefined
          }
        />
      ) : null}
      {cancellable && !stale && !fromPhone ? (
        <Cancel
          trip={trip}
          userId={userId}
          onProblem={setProblem}
          onRefetch={() => void refetch()}
          onOpened={() => page.current?.scrollToEnd({ animated: !reduceMotion })}
        />
      ) : null}
      {cancellable && stale ? (
        <Text variant="small" color="soft">
          To cancel this booking, connect to the internet.
        </Text>
      ) : null}
      {trip.status === 'confirmed' && !cancellable ? (
        <Text variant="small" color="soft">
          {TOO_LATE}
        </Text>
      ) : null}
      {arrival || trip.status !== 'confirmed' ? <SupportButton bookingCode={trip.code} /> : null}
    </Screen>
  );
}

function Arriving({ arrival, host }: { arrival: Arrival; host: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  function open(url: string, otherwise: string) {
    setProblem(null);
    Linking.openURL(url).catch(() => setProblem(otherwise));
  }
  return (
    <View style={styles.section}>
      <Text variant="heading" accessibilityRole="header">
        Getting there
      </Text>
      {/* Selectable, so it can be copied into a taxi app. */}
      <Text selectable>{arrival.address}</Text>
      {arrival.access_instructions ? (
        <View style={styles.words}>
          <Text variant="bodyStrong">Getting in</Text>
          <Text selectable>{arrival.access_instructions}</Text>
        </View>
      ) : null}
      {problem ? <Notice tone="error" selectable messages={problem} /> : null}
      <Button
        label="Open in Maps"
        icon="map-pin"
        variant="quiet"
        fullWidth
        onPress={() => open(mapsUrl(arrival), "We couldn't open Maps. Copy the address instead.")}
      />
      <Button
        label={`Call ${host}`}
        icon="phone"
        variant="quiet"
        fullWidth
        onPress={() =>
          open(
            `tel:${arrival.contact_phone}`,
            `We couldn't start a call. The number is ${arrival.contact_phone}.`,
          )
        }
      />
    </View>
  );
}

const codeOf = (e: unknown): CancelErrorCode => (e instanceof CancelError ? e.code : 'unavailable');

/**
 * Shows the exact refund first, then asks (docs/07). The server works the refund out.
 * What went wrong is kept by the page: this part goes away when the trip can't be refreshed.
 */
function Cancel({
  trip,
  userId,
  onProblem,
  onRefetch,
  onOpened,
}: {
  trip: Trip;
  userId: string;
  onProblem: (problem: Problem | null) => void;
  onRefetch: () => void;
  onOpened: () => void;
}) {
  const queryClient = useQueryClient();
  const preview = useMutation({
    networkMode: 'always',
    mutationFn: () => previewCancel(trip.id),
    onError: (e) => {
      const code = codeOf(e);
      onProblem({ code, cancelling: false });
      // It may have been cancelled somewhere else.
      if (code === 'cannot_cancel' || code === 'booking_not_found') onRefetch();
    },
  });
  const cancel = useMutation({
    networkMode: 'always',
    mutationFn: (shownKobo: number) => cancelBooking(trip.id, shownKobo),
    onSuccess: (refundKobo) => showCancelled(queryClient, userId, trip.id, refundKobo),
    onError: (e) => {
      const code = codeOf(e);
      onProblem({ code, cancelling: true });
      if (code === 'refund_changed') return preview.mutate();
      preview.reset();
      // The answer may have been lost after cancelling: show what the server has now.
      onRefetch();
    },
  });
  const offer = preview.data === undefined ? null : cancelOffer(preview.data, trip.total_kobo);

  // The button that was tapped is gone, so screen readers are taken to the refund, which is
  // read out from there.
  const question = useRef<ComponentRef<typeof View>>(null);
  const body = offer?.body;
  useEffect(() => {
    if (body && question.current) {
      focusForReaders(question.current);
    }
  }, [body]);

  if (!offer) {
    return (
      <Button
        label="Cancel booking"
        variant="quiet"
        fullWidth
        loading={preview.isPending}
        hint="Shows your refund first"
        onPress={() => {
          onProblem(null);
          preview.mutate();
        }}
      />
    );
  }
  return (
    <View style={styles.section} onLayout={onOpened}>
      <View
        ref={question}
        accessible
        accessibilityRole="header"
        accessibilityLabel={`Cancel this booking? ${offer.body}`}
        style={styles.section}
      >
        <Text variant="heading">Cancel this booking?</Text>
        <Text>{offer.body}</Text>
      </View>
      <Button
        label={offer.button}
        variant="danger"
        fullWidth
        loading={cancel.isPending || preview.isPending}
        onPress={() => {
          if (cancel.isPending || preview.data === undefined) return;
          onProblem(null);
          cancel.mutate(preview.data);
        }}
      />
      <Button
        label="Keep my booking"
        variant="quiet"
        fullWidth
        disabled={cancel.isPending}
        onPress={() => {
          onProblem(null);
          preview.reset();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ section: { gap: space.m }, words: { gap: space.xs } });
