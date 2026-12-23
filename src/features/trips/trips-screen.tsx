// Bookings arrive in Phase 7. Signed out, the tab invites sign in (docs/07).
import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';

export function TripsScreen() {
  const { ready, session } = useSession();
  return (
    <Screen title="Trips">
      {!ready ? null : session ? (
        <EmptyState icon="briefcase" title="No trips yet" message="Stays you book show here." />
      ) : (
        <EmptyState
          icon="briefcase"
          title="Sign in to see your trips"
          message="Your bookings show here once you're signed in."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
    </Screen>
  );
}
