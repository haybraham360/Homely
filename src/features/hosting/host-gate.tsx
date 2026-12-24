// The frame both hosting screens share: back, and what to show before anyone is signed in.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { EmptyState } from '@/ui/empty-state';
import { IconButton } from '@/ui/icon-button';
import { NoConnection } from '@/ui/no-connection';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';

export function HostGate({
  title,
  backTo,
  children,
}: {
  title: string;
  backTo: '/account' | '/hosting';
  children: (userId: string) => ReactNode;
}) {
  const { ready, session, keptUserId } = useSession();
  const back = () => (router.canGoBack() ? router.back() : router.replace(backTo));
  return (
    <Screen
      title={title}
      scroll={false}
      header={<IconButton icon="arrow-left" label="Back" onPress={back} />}
    >
      {session ? (
        children(session.user.id)
      ) : !ready ? (
        <Loading />
      ) : keptUserId ? (
        <NoConnection />
      ) : (
        <ScrollView>
          <EmptyState
            icon="user"
            title="Sign in to see your hosting"
            message="Use the account your stays are listed under."
            action={{ label: 'Sign in', onPress: () => askToSignIn() }}
          />
        </ScrollView>
      )}
    </Screen>
  );
}

export function Loading({ what = 'hosting' }: { what?: string }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`Loading your ${what}`}>
      <Skeleton height={160} />
    </View>
  );
}

export { NoConnection as Offline };

/** Over what was last loaded, when it can't be read again. */
export function StaleNotice({ paused, retry }: { paused: boolean; retry: () => void }) {
  return (
    <Notice
      tone="warning"
      messages={
        paused
          ? "You're offline. This is what we last loaded."
          : "We couldn't refresh this. It's what we last loaded."
      }
      action={paused ? undefined : { label: 'Try again', onPress: retry }}
    />
  );
}

/** Before there is anything to show: loading, no connection, or a load that failed. */
export function NotLoaded({
  what,
  paused,
  failed,
  retry,
}: {
  /** "bookings" or "calendar". */
  what: string;
  paused: boolean;
  failed: boolean;
  retry: () => void;
}) {
  if (paused) return <NoConnection />;
  if (!failed) return <Loading what={what} />;
  return (
    <ScrollView>
      <EmptyState
        icon="alert-circle"
        title={`We couldn't load your ${what}`}
        message="Check your connection and try again."
        action={{ label: 'Try again', onPress: retry }}
      />
    </ScrollView>
  );
}
