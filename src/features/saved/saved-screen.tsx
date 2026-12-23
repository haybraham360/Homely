// Saved stays: one simple list, newest first (docs/01, docs/07).
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { stayHref } from '@/features/stay/stay-params';
import { space } from '@/theme';
import { EmptyState } from '@/ui/empty-state';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { StayCard, type StayCardData } from '@/ui/stay-card';
import { useAnnounce } from '@/ui/use-announce';

import { SavedError } from './api';
import { useSavedStays, useSaveToggle } from './hooks';
import { listErrorWords, toSavedCard } from './present';

const EMPTY_MESSAGE = 'Tap the heart on a stay to keep it here.';

export function SavedScreen() {
  const { ready, session } = useSession();
  return (
    <Screen title="Saved" scroll={false}>
      {!ready ? (
        <Skeleton height={96} />
      ) : session ? (
        <SavedList />
      ) : (
        <EmptyState
          icon="heart"
          title="No saved stays yet"
          message={`${EMPTY_MESSAGE} Saved on another phone? Sign in to see them here.`}
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
    </Screen>
  );
}

function SavedList() {
  const saved = useSavedStays();
  const heart = useSaveToggle();
  // Stays removed here leave the list at once, and come back if removing fails.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<string | undefined>();
  useAnnounce(said);

  function remove(id: string, title: string) {
    setRemoved((now) => new Set(now).add(id));
    setSaid(`Removed ${title} from saved`);
    heart.toggle(id, false, () =>
      setRemoved((now) => {
        const next = new Set(now);
        next.delete(id);
        return next;
      }),
    );
  }

  if (saved.isPending) {
    // Paused means offline with nothing loaded yet.
    if (saved.fetchStatus === 'paused') {
      return (
        <EmptyState
          icon="wifi-off"
          title="No connection"
          message="You're offline. We'll load this when you're back."
        />
      );
    }
    return (
      <View
        style={styles.list}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading saved stays"
      >
        <Skeleton height={240} />
        <Skeleton height={240} />
      </View>
    );
  }
  const errorWords = saved.isError
    ? listErrorWords(saved.error instanceof SavedError ? saved.error.code : 'unavailable')
    : null;
  if (errorWords && !saved.data) {
    return (
      <EmptyState
        icon="alert-circle"
        title={errorWords.title}
        message={errorWords.message}
        action={{ label: 'Try again', onPress: () => void saved.refetch() }}
      />
    );
  }

  const stays = (saved.data ?? [])
    .map(toSavedCard)
    .filter((stay): stay is StayCardData => stay !== null)
    .filter((stay) => !removed.has(stay.id))
    // Removed on another screen since this list loaded.
    .filter((stay) => heart.savedIds === undefined || heart.savedIds.includes(stay.id));
  if (stays.length === 0) {
    return <EmptyState icon="heart" title="No saved stays yet" message={EMPTY_MESSAGE} />;
  }
  return (
    <FlatList
      data={stays}
      keyExtractor={(stay) => stay.id}
      contentContainerStyle={styles.list}
      onRefresh={() => void saved.refetch()}
      refreshing={saved.isRefetching}
      // A failed refresh keeps the list and says so above it (docs/06: last results kept).
      ListHeaderComponent={
        errorWords ? (
          <Notice
            tone="warning"
            messages={errorWords.message}
            action={{ label: 'Try again', onPress: () => void saved.refetch() }}
          />
        ) : undefined
      }
      renderItem={({ item }) => (
        <StayCard
          stay={item}
          onPress={() => router.push(stayHref(item.id, null))}
          onToggleSave={() => remove(item.id, item.title)}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { gap: space.xl, paddingBottom: space.xl },
});
