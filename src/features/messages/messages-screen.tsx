// Chats arrive in Phase 9. Signed out, the tab invites sign in (docs/07).
import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';

export function MessagesScreen() {
  const { ready, session } = useSession();
  return (
    <Screen title="Messages">
      {!ready ? (
        <Skeleton height={96} />
      ) : session ? (
        <EmptyState
          icon="message-square"
          title="No messages yet"
          message="Chats with hosts show here."
        />
      ) : (
        <EmptyState
          icon="message-square"
          title="Sign in to see your messages"
          message="Chats with hosts show here once you're signed in."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
    </Screen>
  );
}
