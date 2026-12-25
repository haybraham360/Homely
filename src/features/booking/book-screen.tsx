// Check and pay (docs/07): dates, guests, the quote_booking() breakdown, refund dates, terms and one
// pay button. The hold starts on tapping pay, not before. A phone number is asked for at first
// booking. Nothing about money is worked out here.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';

import { fetchProfile } from '@/features/account/api';
import { askToSignIn } from '@/features/account/after-sign-in';
import { accountKeys } from '@/features/account/keys';
import { useSession } from '@/features/account/session';
import { useQuote, useRefundRules, useStay } from '@/features/stay/hooks';
import { StayError, type QuoteErrorCode } from '@/features/stay/api';
import { quoteNote, refundLines, type StayFacts } from '@/features/stay/present';
import { formatDateRange, isIsoDate, todayInLagos, type IsoDate } from '@/lib/dates';
import { isOnlineDemo } from '@/lib/online-demo';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Field, type FieldHandle } from '@/ui/field';
import { IconButton } from '@/ui/icon-button';
import { LegalLinks } from '@/ui/link-buttons';
import { NoConnection } from '@/ui/no-connection';
import { Notice } from '@/ui/notice';
import { PriceBreakdown } from '@/ui/price-breakdown';
import { Screen } from '@/ui/screen';
import { Loading, Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { BookError, savePhone, startBooking } from './api';
import { openPayPage } from './open-pay-page';
import {
  bookErrorWords,
  checkPhone,
  payHint,
  payLabel,
  PHONE_IN_DEMO,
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
  const { ready, session, keptUserId } = useSession();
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
        <Loading what="this booking" height={160} />
      </Screen>
    );
  }
  if (!session && keptUserId) {
    return (
      <Screen title="Check and pay" header={back}>
        <NoConnection />
      </Screen>
    );
  }
  if (!session) {
    return (
      <Screen title="Check and pay" header={back}>
        <EmptyState
          icon="user"
          title="Sign in to book"
          message="Sign in to pay for this stay."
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
  // The total of a hold the server already has; paying again must expect that amount.
  const [heldTotal, setHeldTotal] = useState<number | null>(null);
  const phoneField = useRef<FieldHandle>(null);
  const needsPhone = profile.data != null && !profile.data.phone;
  const problemWords = problem ? bookErrorWords(problem.code, problem.total) : undefined;
  // Error notices announce themselves; a price change must be heard too.
  useAnnounce(problem?.code === 'price_changed' ? problemWords : undefined);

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
      await openPayPage(started.authorization_url, started.booking_id);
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
        if (e instanceof PhoneProblem) {
          setPhoneError(e.message);
          phoneField.current?.focus();
          return;
        }
        const code = e instanceof BookError ? e.code : 'payment_unavailable';
        const newTotal = e instanceof BookError ? e.newTotalKobo : undefined;
        setProblem({ code, total: newTotal });
        if (code === 'price_changed' && newTotal != null) {
          // Pay the held total next; load the new breakdown from quote_booking().
          setHeldTotal(newTotal);
          void quote.refetch();
        }
        // The stay page must not still show these dates as free.
        if (code === 'dates_unavailable')
          void queryClient.invalidateQueries({ queryKey: ['stay', id] });
      },
    });
  }

  const loading = stay.isPending || quote.isPending || rules.isPending || profile.isPending;
  const paused = [stay, quote, rules, profile].some((q) => q.fetchStatus === 'paused');
  if (loading) {
    if (paused)
      return (
        <Screen title="Check and pay" header={back}>
          <NoConnection />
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
  const loadProblem = loadProblemWords(stay.error, quote.error, stay.data);
  if (loadProblem) {
    return (
      <Screen title="Check and pay" header={back}>
        <Notice
          tone="error"
          messages={loadProblem}
          action={{ label: 'Go back', onPress: goBack }}
        />
      </Screen>
    );
  }
  // A quiet refresh that fails keeps what is loaded: the server checks the price again anyway.
  if (!stay.data || !quote.data || !rules.data || !profile.data) {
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

  const total = heldTotal ?? quote.data.total_kobo;
  const guestsLine = guests === 1 ? '1 guest' : `${guests} guests`;
  const action = problem ? problemAction(problem.code) : undefined;
  const blocked = problem != null && BLOCKING.has(problem.code);

  return (
    <KeyboardAvoidingView style={styles.fill} behavior="padding">
      <Screen title="Check and pay" header={back}>
        <View style={styles.section}>
          <Text variant="bodyStrong">{stay.data.title}</Text>
          <Text>{`${formatDateRange(checkIn, checkOut, today)} · ${guestsLine}`}</Text>
        </View>

        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            Price
          </Text>
          {/* Lines only when they add up to the total being paid. */}
          <PriceBreakdown
            lines={quote.data.total_kobo === total ? priceLines(quote.data) : []}
            totalKobo={total}
          />
        </View>

        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            If you cancel
          </Text>
          {refundLines(checkIn, today, rules.data).map((line) => (
            <Text key={line}>{line}</Text>
          ))}
          <Text color="soft">By paying you agree to Homely&apos;s terms.</Text>
          <LegalLinks only="terms" />
        </View>

        {needsPhone ? (
          <View style={styles.section}>
            <Field
              ref={phoneField}
              label="Phone number"
              hint={isOnlineDemo() ? PHONE_IN_DEMO : PHONE_WHY}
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

        {problem && problemWords ? (
          <Notice
            tone={problem.code === 'price_changed' ? 'warning' : 'error'}
            messages={problemWords}
            action={action}
          />
        ) : null}

        {blocked ? null : (
          <Text color="soft">
            {isOnlineDemo() ? 'This is a demo, so no real money moves. ' : ''}When you tap pay, we
            hold these dates for you while you pay.
          </Text>
        )}
        {blocked ? null : (
          <Button
            label={payLabel(total)}
            onPress={() => onPay(total)}
            loading={pay.isPending}
            disabled={quote.isFetching}
            hint={payHint()}
            fullWidth
          />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

class PhoneProblem extends Error {}

/** Problems paying again can't fix: the pay button goes, and the notice says what to do. */
const BLOCKING: ReadonlySet<BookErrorCode> = new Set([
  'dates_unavailable',
  'invalid_dates',
  'invalid_nights',
  'too_many_guests',
  'own_listing',
  'listing_unavailable',
  'not_signed_in',
]);

function problemAction(code: BookErrorCode): { label: string; onPress: () => void } | undefined {
  switch (code) {
    case 'dates_unavailable':
      return { label: 'Choose other dates', onPress: goBack };
    case 'invalid_dates':
    case 'invalid_nights':
    case 'too_many_guests':
    case 'own_listing':
    case 'listing_unavailable':
      return { label: 'Go back', onPress: goBack };
    case 'not_signed_in':
      return { label: 'Sign in', onPress: () => askToSignIn() };
    default:
      return undefined;
  }
}

/** Load problems trying again won't fix, in the stay page's words; null for connection trouble. */
function loadProblemWords(
  stayError: Error | null,
  quoteError: Error | null,
  stay: StayFacts | undefined,
): string | null {
  if (stayError instanceof StayError && stayError.code === 'not_found')
    return "This stay isn't available any more.";
  if (quoteError instanceof StayError && quoteError.code !== 'unavailable' && stay)
    return quoteNote(quoteError.code as QuoteErrorCode, stay);
  return null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  section: { gap: space.s, marginBottom: space.l },
});
