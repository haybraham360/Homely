import { ScrollView } from 'react-native';

import { EmptyState } from './empty-state';

/** Offline, with nothing kept on the phone to show. Scrolls, for the largest text sizes. */
export function NoConnection({ message }: { message?: string }) {
  return (
    <ScrollView>
      <EmptyState
        icon="wifi-off"
        title="No connection"
        message={message ?? "You're offline. We'll load this when you're back."}
      />
    </ScrollView>
  );
}
