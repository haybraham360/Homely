// The frame both hosting screens share: back, and what to show before anyone is signed in.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { EmptyState } from '@/ui/empty-state';
import { IconButton } from '@/ui/icon-button';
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
        <Offline />
      ) : (
        <EmptyState
          icon="user"
          title="Sign in to see your hosting"
          message="Use the account your stays are listed under."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
    </Screen>
  );
}

export function Loading() {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your hosting">
      <Skeleton height={160} />
    </View>
  );
}

export function Offline() {
  return (
    <EmptyState
      icon="wifi-off"
      title="No connection"
      message="You're offline. We'll load this when you're back."
    />
  );
}

/** Before there is anything to show: loading, no connection, or a load that failed. */
export function NotLoaded({
  paused,
  failed,
  retry,
}: {
  paused: boolean;
  failed: boolean;
  retry: () => void;
}) {
  if (paused) return <Offline />;
  if (!failed) return <Loading />;
  return (
    <EmptyState
      icon="alert-circle"
      title="We couldn't load your hosting"
      message="Check your connection and try again."
      action={{ label: 'Try again', onPress: retry }}
    />
  );
}
