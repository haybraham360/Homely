// Placeholder until Phase 4 brings the search bar and home rows.
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

export function ExploreScreen() {
  return (
    <Screen>
      <Text variant="question" accessibilityRole="header">
        Where do you want to stay?
      </Text>
      <Text color="soft">Type it the way you&apos;d say it. English or Pidgin is fine.</Text>
      <EmptyState icon="home" title="Stays will show here" message="Search is on its way." />
    </Screen>
  );
}
