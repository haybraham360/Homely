// Placeholder until Phase 5 builds the stay page, so tapping a stay goes somewhere honest.
import { router } from 'expo-router';

import { EmptyState } from '@/ui/empty-state';
import { IconButton } from '@/ui/icon-button';
import { Screen } from '@/ui/screen';

export function StayPlaceholderScreen() {
  return (
    <Screen header={<IconButton icon="chevron-left" label="Back" onPress={() => router.back()} />}>
      <EmptyState
        icon="home"
        title="Stay details are on their way"
        message="Go back to keep looking."
      />
    </Screen>
  );
}
