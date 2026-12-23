// Check and pay (docs/07): dates, guests, the quote_booking() breakdown, refund dates, terms and one
// pay button. The hold starts on tapping pay, not before. A phone number is asked for at first
// booking. Nothing about money is worked out here.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { fetchProfile } from '@/features/account/api';
import { askToSignIn } from '@/features/account/after-sign-in';
import { accountKeys } from '@/features/account/keys';
import { useSession } from '@/features/account/session';
import { useQuote, useRefundRules, useStay } from '@/features/stay/hooks';
import { refundLines } from '@/features/stay/present';
import { formatDateRange, isIsoDate, todayInLagos, type IsoDate } from '@/lib/dates';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Field } from '@/ui/field';
import { IconButton } from '@/ui/icon-button';
import { Notice } from '@/ui/notice';
import { PriceBreakdown } from '@/ui/price-breakdown';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';

import { BookError, savePhone, startBooking } from './api';
import {
  bookErrorWords,
  checkPhone,
  payLabel,
  PHONE_WHY,
  priceLines,
  type BookErrorCode,
} from './present';

type Params = { id?: string; check_in?: string; check_out?: string; guests?: string };

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

const back = <IconButton icon="chevron-left" label="Back" onPress={goBack} />;

/** Reads the route's params. Anything that doesn't parse gives null. */
export function readBookParams(p: Params) {
  const guests = Number(p.guests);
  if (
    !p.id ||
    !p.check_in ||
    !p.check_out ||
    !isIsoDate(p.check_in) ||
    !isIsoDate(p.check_out) ||
    !Number.isInteger(guests) ||
    guests < 1
  )
    return null;
  return { id: p.id, checkIn: p.check_in as IsoDate, checkOut: p.check_out as IsoDate, guests };
}

export function BookScreen() {
  const params = readBookParams(useLocalSearchParams<Params>());
  const { ready, session } = useSession();
  if (!params) {
    return (
      <Screen title="Check and pay" header={back}>
        <EmptyState
          icon="alert-circle"
          title="Nothing to pay for"
          message="Go back to the stay and choose your dates."
          action={{ label: 'Go back', onPress: goBack }}
        />
      </Screen>
    );
  }
  if (!ready) {
    return (
      <Screen title="Check and pay" header={back}>
        <Skeleton height={160} />
      </Screen>
    );
  }
  if (!session) {
    return (
      <Screen title="Check and pay" header={back}>
        <EmptyState
          icon="user"
          title="Sign in to book"
          message="Sign in with your email to pay for this stay."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      </Screen>
    );
  }
  return <CheckAndPay {...params} userId={session.user.id} />;
}

type Props = { id: string; checkIn: IsoDate; checkOut: IsoDate; guests: number; userId: string };

function CheckAndPay({ id, checkIn, checkOut, guests, userId }: Props) {
  const queryClient = useQueryClient();
  const today = todayInLagos();
  const dates = { checkIn, checkOut };
  const stay = useStay(id);
  const quote = useQuote(id, dates, guests, true);
  const rules = useRefundRules();
  const profile = useQuery({
    queryKey: accountKeys.profile(userId),
    queryFn: () => fetchProfile(userId),
  });
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const [problem, setProblem] = useState<{ code: BookErrorCode; total?: number } | null>(null);
  const needsPhone = profile.data != null && !profile.data.phone;

  const pay = useMutation({
    networkMode: 'always',
    mutationFn: async (expectedTotalKobo: number) => {
      if (needsPhone) {
        const checked = checkPhone(phone);
        if (!checked.ok) throw new PhoneProblem(checked.error);
        await savePhone(userId, checked.value);
        await queryClient.invalidateQueries({ queryKey: accountKeys.profile(userId) });
      }
      const started = await startBooking({
        listing_id: id,
        check_in: checkIn,
        check_out: checkOut,
        guests,
        expected_total_kobo: expectedTotalKobo,
      });
      // However the browser closes (paid, cancelled or sent back), the status screen asks Paystack.
      await WebBrowser.openAuthSessionAsync(started.authorization_url, Linking.createURL('/trip'));
      return started.booking_id;
    },
  });

  function onPay(totalKobo: number) {
    if (pay.isPending) return;
    setProblem(null);
    setPhoneError(undefined);
    pay.mutate(totalKobo, {
      onSuccess: (bookingId) =>
        router.replace({ pathname: '/trip/[id]', params: { id: bookingId, from: 'payment' } }),
      onError: (e) => {
        if (e instanceof PhoneProblem) return setPhoneError(e.message);
        const code = e instanceof BookError ? e.code : 'payment_unavailable';
        setProblem({ code, total: e instanceof BookError ? e.newTotalKobo : undefined });
        // A new price: load it from quote_booking() so the button shows it before paying again.
        if (code === 'price_changed') void quote.refetch();
      },
    });
  }

  const loading = stay.isPending || quote.isPending || rules.isPending || profile.isPending;
  const paused = [stay, quote, rules, profile].some((q) => q.fetchStatus === 'paused');
  if (loading) {
    if (paused)
      return (
        <Screen title="Check and pay" header={back}>
          <EmptyState
            icon="wifi-off"
            title="No connection"
            message="You're offline. We'll load this when you're back."
          />
        </Screen>
      );
    return (
      <Screen title="Check and pay" header={back}>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading the price">
          <Skeleton height={24} />
          <Skeleton height={160} />
        </View>
      </Screen>
    );
  }
  if (stay.isError || quote.isError || rules.isError || profile.isError) {
    return (
      <Screen title="Check and pay" header={back}>
        <Notice
          tone="error"
          messages="We couldn't load the price. Check your connection and try again."
          action={{
            label: 'Try again',
            onPress: () => {
              void stay.refetch();
              void quote.refetch();
              void rules.refetch();
              void profile.refetch();
            },
          }}
        />
      </Screen>
    );
  }

  const total = quote.data.total_kobo;
  const guestsLine = guests === 1 ? '1 guest' : `${guests} guests`;
  const datesTaken = problem?.code === 'dates_unavailable';

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen title="Check and pay" header={back}>
        <View style={styles.section}>
          <Text variant="bodyStrong">{stay.data.title}</Text>
          <Text>{`${formatDateRange(checkIn, checkOut, today)} · ${guestsLine}`}</Text>
        </View>

        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            Price
          </Text>
          <PriceBreakdown lines={priceLines(quote.data)} totalKobo={total} />
        </View>

        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            If you cancel
          </Text>
          {refundLines(checkIn, today, rules.data).map((line) => (
            <Text key={line}>{line}</Text>
          ))}
          <Text color="soft">
            By paying you agree to Homely&apos;s terms. You can read them in Account.
          </Text>
        </View>

        {needsPhone ? (
          <View style={styles.section}>
            <Field
              label="Phone number"
              hint={PHONE_WHY}
              value={phone}
              onChangeText={setPhone}
              error={phoneError}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              returnKeyType="done"
            />
          </View>
        ) : null}

        {problem ? (
          <Notice
            tone={problem.code === 'price_changed' ? 'warning' : 'error'}
            messages={bookErrorWords(problem.code, problem.total)}
            action={datesTaken ? { label: 'Choose other dates', onPress: goBack } : undefined}
          />
        ) : null}

        {datesTaken ? null : (
          <Button
            label={payLabel(total)}
            onPress={() => onPay(total)}
            loading={pay.isPending}
            disabled={quote.isFetching}
            hint="Opens Paystack to pay. Your dates are held when you tap."
            fullWidth
          />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

class PhoneProblem extends Error {}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  section: { gap: space.s, marginBottom: space.l },
});
