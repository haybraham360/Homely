// In place of a screen that broke. Says what to do, and tells our team where in the code it was.
import { router, type ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';

import { reportCrash } from '@/lib/crash';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';
import { useAnnounce } from '@/ui/use-announce';

export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    void reportCrash(error);
  }, [error]);
  useAnnounce('This screen stopped working');
  return (
    <Screen>
      <EmptyState
        icon="alert-circle"
        title="This screen stopped working"
        message="Your bookings and messages are safe. Try again, or go back to Explore."
        action={{ label: 'Try again', onPress: () => void retry() }}
      />
      <Button
        label="Go to Explore"
        variant="quiet"
        onPress={() => {
          router.replace('/');
          void retry();
        }}
      />
    </Screen>
  );
}
