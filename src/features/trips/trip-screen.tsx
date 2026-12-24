// One trip (docs/07): dates, booking code, exact address, arriving, price paid and cancelling.
// Coming back from Paystack, or for a hold not yet paid, it is the payment status screen instead.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { PaymentStatusScreen } from '@/features/booking/payment-status-screen';
import { priceLines } from '@/features/booking/present';
import { clock } from '@/features/stay/present';
import { formatDateRange, nightsBetween, todayInLagos } from '@/lib/dates';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { FeatureRow } from '@/ui/feature-row';
import { IconButton } from '@/ui/icon-button';
import { Notice } from '@/ui/notice';
import { PriceBreakdown } from '@/ui/price-breakdown';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { cancelBooking, CancelError, previewCancel } from './api';
import { useTrips } from './hooks';
import { tripKeys } from './keys';
import {
  canCancel,
  cancelErrorWords,
  cancelOffer,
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
  const { ready, session } = useSession();
  if (from === 'payment') return <PaymentStatusScreen />;
  if (!ready) {
    return (
      <Screen header={back}>
        <Skeleton height={160} />
      </Screen>
    );
  }
  if (!session) {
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
  return <LoadedTrip id={id ?? ''} userId={session.user.id} />;
}

function LoadedTrip({ id, userId }: { id: string; userId: string }) {
  const { trips, looking, offline, failed, refreshing, refetch } = useTrips(userId);
  const trip = trips?.find((t) => t.id === id);

  if (trip?.status === 'held') return <PaymentStatusScreen />;
  if (trip)
    return <Details trip={trip} stale={offline || failed} onRefetch={() => void refetch()} />;

  const waiting = looking || refreshing || (!trips && !offline && !failed);
  return (
    <Screen title="Your trip" header={back}>
      {waiting ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your trip">
          <Skeleton height={160} />
        </View>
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

function Details({
  trip,
  stale,
  onRefetch,
}: {
  trip: Trip;
  stale: boolean;
  onRefetch: () => void;
}) {
  const today = todayInLagos();
  const { stay, arrival } = trip;
  const refund = refundWords(trip);
  const off = trip.status === 'cancelled' || trip.status === 'expired';
  return (
    <Screen title={stay?.title ?? 'Your trip'} header={back}>
      {stale ? (
        <Notice
          tone="warning"
          messages="We couldn't refresh this trip. These are the details saved on this phone."
        />
      ) : null}
      {off ? (
        <Notice
          title={trip.status === 'cancelled' ? 'Booking cancelled' : 'Not booked'}
          messages={refund ?? 'This booking is no longer active.'}
        />
      ) : null}

      <View>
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

      {arrival ? <Arriving arrival={arrival} host={stay?.host_first_name ?? 'your host'} /> : null}

      <View style={styles.section}>
        <Text variant="heading" accessibilityRole="header">
          {trip.paid ? 'Price paid' : 'Price'}
        </Text>
        <PriceBreakdown
          lines={priceLines({ ...trip, nights: nightsBetween(trip.check_in, trip.check_out) })}
          totalKobo={trip.total_kobo}
        />
      </View>

      {canCancel(trip, today) && !stale ? <Cancel trip={trip} onRefetch={onRefetch} /> : null}
      {trip.status === 'confirmed' && !canCancel(trip, today) ? (
        <Text variant="small" color="soft">
          {TOO_LATE}
        </Text>
      ) : null}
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
      {arrival.access_instructions ? <Text selectable>{arrival.access_instructions}</Text> : null}
      {problem ? <Notice tone="error" messages={problem} /> : null}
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

/** Shows the exact refund first, then asks (docs/07). The server works the refund out. */
function Cancel({ trip, onRefetch }: { trip: Trip; onRefetch: () => void }) {
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<CancelErrorCode | null>(null);
  const preview = useMutation({
    networkMode: 'always',
    mutationFn: () => previewCancel(trip.id),
    onError: (e) => setProblem(codeOf(e)),
  });
  const cancel = useMutation({
    networkMode: 'always',
    mutationFn: (shownKobo: number) => cancelBooking(trip.id, shownKobo),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tripKeys.all }),
    onError: (e) => {
      const code = codeOf(e);
      setProblem(code);
      if (code === 'refund_changed') return preview.mutate();
      preview.reset();
      // The answer may have been lost after cancelling: show what the server has now.
      onRefetch();
    },
  });
  const offer = preview.data === undefined ? null : cancelOffer(preview.data, trip.total_kobo);
  useAnnounce(offer?.body);

  return (
    <View style={styles.section}>
      {problem ? <Notice tone="error" messages={cancelErrorWords(problem)} /> : null}
      {offer ? (
        <>
          <Text variant="heading" accessibilityRole="header">
            Cancel this booking?
          </Text>
          <Text>{offer.body}</Text>
          <Button
            label={offer.button}
            variant="danger"
            fullWidth
            loading={cancel.isPending || preview.isPending}
            onPress={() => {
              if (cancel.isPending || preview.data === undefined) return;
              setProblem(null);
              cancel.mutate(preview.data);
            }}
          />
          <Button
            label="Keep my booking"
            variant="quiet"
            fullWidth
            disabled={cancel.isPending}
            onPress={() => {
              setProblem(null);
              preview.reset();
            }}
          />
        </>
      ) : (
        <Button
          label="Cancel booking"
          variant="quiet"
          fullWidth
          loading={preview.isPending}
          hint="Shows your refund first"
          onPress={() => {
            setProblem(null);
            preview.mutate();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ section: { gap: space.m } });
