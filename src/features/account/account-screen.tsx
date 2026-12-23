// Signed out: an invitation to sign in. Signed in: who you are and sign out for now;
// name editing and deleting the account follow in this phase. The gallery link shows
// only in development builds.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';

import { askToSignIn } from './after-sign-in';
import { signOut } from './api';
import { useSession } from './session';
import { signOutWords } from './sign-in';

export function AccountScreen() {
  const { ready, session } = useSession();
  const queryClient = useQueryClient();
  // Nothing one person saw is kept for the next person on this phone.
  const leave = useMutation({
    mutationFn: signOut,
    networkMode: 'always',
    onSuccess: () => queryClient.clear(),
  });
  return (
    <Screen title="Account">
      {!ready ? (
        <Skeleton height={96} />
      ) : session ? (
        <>
          <Text variant="body">Signed in as {session.user.email}</Text>
          {leave.error ? <Notice tone="error" messages={signOutWords(leave.error)} /> : null}
          <Button
            label="Sign out"
            variant="quiet"
            icon="log-out"
            loading={leave.isPending}
            onPress={() => leave.mutate()}
          />
        </>
      ) : (
        <EmptyState
          icon="user"
          title="Sign in to manage your account"
          message="Save stays, book and message hosts once you're signed in."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
      {__DEV__ ? (
        <Button
          label="Component gallery"
          variant="quiet"
          icon="grid"
          hint="Development only"
          onPress={() => router.push('/gallery')}
        />
      ) : null}
    </Screen>
  );
}
