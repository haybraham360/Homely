// Signed out: an invitation to sign in. Signed in: who you are and sign out for now;
// name editing and deleting the account follow in this phase. The gallery link shows
// only in development builds.
import { router } from 'expo-router';

import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { askToSignIn } from './after-sign-in';
import { signOut } from './api';
import { useSession } from './session';

export function AccountScreen() {
  const { ready, session } = useSession();
  return (
    <Screen title="Account">
      {!ready ? null : session ? (
        <>
          <Text variant="body">Signed in as {session.user.email}</Text>
          <Button label="Sign out" variant="quiet" icon="log-out" onPress={() => void signOut()} />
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
