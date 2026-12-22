// Placeholder. Phase 6 adds sign in, and the sign-in button with it.
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';

export function MessagesScreen() {
  return (
    <Screen title="Messages">
      <EmptyState
        icon="message-square"
        title="Sign in to see your messages"
        message="Chats with hosts show here once you're signed in."
      />
    </Screen>
  );
}
