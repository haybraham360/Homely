import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, type ListViewToken } from 'react-native';

import { screenMargin, space } from '@/theme';

import { IconButton } from './icon-button';
import { StayCardSkeleton } from './skeleton';
import { StayCard, type StayCardData } from './stay-card';
import { Text } from './text';
import { useAppWidth } from './use-app-width';

type Props = {
  title: string;
  /** Which dates the totals are for, such as "Totals for 25–27 Dec". */
  caption?: string;
  stays: StayCardData[];
  loading?: boolean;
  onPressTitle: () => void;
  onPressStay: (id: string) => void;
  onToggleSave?: (id: string) => void;
};

/** A home-screen row of stays that slides sideways. The next card always peeks in. */
export function StayShelf({
  title,
  caption,
  stays,
  loading = false,
  onPressTitle,
  onPressStay,
  onToggleSave,
}: Props) {
  const width = useAppWidth();
  const cardWidth = Math.round((width - screenMargin) * 0.62);
  // Cards load their photo only once they have been on screen.
  const [onScreen, setOnScreen] = useState<ReadonlySet<string>>(new Set());
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    setOnScreen((seen) => {
      const next = new Set(seen);
      for (const v of viewableItems) next.add((v.item as StayCardData).id);
      return next.size === seen.size ? seen : next;
    });
  }, []);

  return (
    <View style={styles.shelf}>
      <View style={styles.header}>
        {/* The title stays a heading for screen readers; the arrow is the button. */}
        <Pressable accessible={false} onPress={onPressTitle} style={styles.headerText}>
          <Text variant="rowTitle" accessibilityRole="header">
            {title}
          </Text>
          {caption ? (
            <Text variant="small" color="soft">
              {caption}
            </Text>
          ) : null}
        </Pressable>
        <IconButton icon="chevron-right" label={`Show all: ${title}`} onPress={onPressTitle} />
      </View>

      {loading ? (
        <View style={styles.loadingRow}>
          {[0, 1].map((i) => (
            <View key={i} style={{ width: cardWidth }}>
              <StayCardSkeleton compact />
            </View>
          ))}
        </View>
      ) : (
        <FlatList
          data={stays}
          keyExtractor={(s) => s.id}
          horizontal
          initialNumToRender={3}
          maxToRenderPerBatch={2}
          windowSize={3}
          showsHorizontalScrollIndicator={false}
          snapToInterval={cardWidth + space.m}
          decelerationRate="fast"
          contentContainerStyle={styles.row}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 20 }}
          renderItem={({ item }) => (
            <View style={{ width: cardWidth }}>
              <StayCard
                stay={item}
                size="compact"
                active={onScreen.has(item.id)}
                onPress={() => onPressStay(item.id)}
                onToggleSave={onToggleSave ? () => onToggleSave(item.id) : undefined}
              />
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  shelf: { gap: space.m },
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: screenMargin,
  },
  headerText: { flex: 1 },
  row: { paddingHorizontal: screenMargin, gap: space.m },
  loadingRow: {
    flexDirection: 'row',
    gap: space.m,
    paddingHorizontal: screenMargin,
    overflow: 'hidden',
  },
});
