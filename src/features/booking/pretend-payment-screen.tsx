// Pretend payment (docs/13): only in the online demo, in place of Paystack's page. It asks for no
// card, and says plainly that no money moves.
import { useMutation, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { formatNaira } from '@/lib/money';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { NoConnection } from '@/ui/no-connection';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Loading } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { goBackToApp } from './go-back-to-app';
import { askPretendPayment, PretendError, pretendWords } from './pretend-payment';

const REFUSED = 'The pretend card was refused. Nothing was paid. You can try again.';

function goTrips() {
  router.replace('/trips');
}

export function PretendPaymentScreen() {
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const reference = typeof ref === 'string' ? ref : '';
  const payment = useQuery({
    queryKey: ['pretend-payment', reference],
    queryFn: () => askPretendPayment(reference),
    enabled: reference !== '',
    retry: false,
  });
  const answer = useMutation({
    mutationFn: (choice: 'yes' | 'no') => askPretendPayment(reference, choice),
    networkMode: 'always',
    onSuccess: (now) => {
      if (now.status === 'success') goBackToApp(now.callback_url);
    },
  });
  const now = answer.data ?? payment.data;
  const refused = now?.status === 'failed' && !answer.isPending;
  useAnnounce(refused ? REFUSED : undefined);

  const code = payment.error instanceof PretendError ? payment.error.code : null;
  const gone = answer.error instanceof PretendError && answer.error.code === 'not_found';
  if (reference === '' || code === 'not_found' || gone) {
    return (
      <Screen>
        <EmptyState
          icon="credit-card"
          title="Nothing to pay here"
          message={pretendWords('not_found')}
          action={{ label: 'Go to Trips', onPress: goTrips }}
        />
      </Screen>
    );
  }
  if (!now) {
    return (
      <Screen title="Pretend payment">
        {payment.fetchStatus === 'paused' ? <NoConnection /> : null}
        {payment.error ? (
          <Notice
            tone={code === 'offline' ? 'warning' : 'error'}
            messages={pretendWords(code ?? 'unavailable')}
            action={{ label: 'Try again', onPress: () => void payment.refetch() }}
          />
        ) : payment.fetchStatus === 'paused' ? null : (
          <Loading what="your payment" height={160} />
        )}
      </Screen>
    );
  }
  if (now.status === 'success') {
    return (
      <Screen title="Paid (pretend)">
        <Text color="soft">No real money moved.</Text>
        <Button
          label="Back to your booking"
          onPress={() => goBackToApp(now.callback_url)}
          fullWidth
        />
      </Screen>
    );
  }
  const problem = answer.error
    ? pretendWords(answer.error instanceof PretendError ? answer.error.code : 'unavailable')
    : undefined;
  return (
    <Screen title="Pretend payment">
      <Text>
        This is a demo. No real money moves, and no card is needed. In the real app, this is
        Paystack&apos;s page.
      </Text>
      {refused ? <Notice tone="warning" messages={REFUSED} /> : null}
      {problem ? <Notice tone="error" messages={problem} /> : null}
      <View style={styles.buttons}>
        <Button
          label={`Pay ${formatNaira(now.amount_kobo)} (pretend)`}
          loading={answer.isPending && answer.variables === 'yes'}
          disabled={answer.isPending}
          onPress={() => answer.mutate('yes')}
          fullWidth
        />
        <Button
          label="Pretend the card is refused"
          variant="quiet"
          loading={answer.isPending && answer.variables === 'no'}
          disabled={answer.isPending}
          onPress={() => answer.mutate('no')}
          fullWidth
        />
        <Button
          label="Leave without paying"
          variant="quiet"
          disabled={answer.isPending}
          onPress={() => goBackToApp(now.callback_url)}
          fullWidth
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ buttons: { gap: space.m } });
