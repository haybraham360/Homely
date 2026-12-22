// Placeholder until saved stays are built.
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';

export function SavedScreen() {
  return (
    <Screen title="Saved">
      <EmptyState
        icon="heart"
        title="No saved stays yet"
        message="Tap the heart on a stay to keep it here."
      />
    </Screen>
  );
}
