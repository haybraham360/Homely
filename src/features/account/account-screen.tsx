// Placeholder. The gallery link shows only in development builds.
import { router } from 'expo-router';

import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';

export function AccountScreen() {
  return (
    <Screen title="Account">
      <EmptyState
        icon="user"
        title="Your account"
        message="Your details and settings show here once you're signed in."
      />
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
