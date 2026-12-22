// Placeholder. Phase 6 adds sign in, and the sign-in button with it.
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';

export function TripsScreen() {
  return (
    <Screen title="Trips">
      <EmptyState
        icon="briefcase"
        title="Sign in to see your trips"
        message="Your bookings show here once you're signed in."
      />
    </Screen>
  );
}
