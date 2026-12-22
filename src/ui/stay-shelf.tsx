import { useCallback, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type ListViewToken,
} from 'react-native';

import { screenMargin, space } from '@/theme';

import { Icon } from './icon';
import { StayCardSkeleton } from './skeleton';
import { StayCard, type StayCardData } from './stay-card';
import { Text } from './text';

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
  const { width } = useWindowDimensions();
  const cardWidth = Math.round((width - screenMargin) * 0.62);
  // Cards off screen load only their first photo.
  const [onScreen, setOnScreen] = useState<ReadonlySet<string>>(new Set());
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    setOnScreen(new Set(viewableItems.map((v) => (v.item as StayCardData).id)));
  }, []);

  return (
    <View style={styles.shelf}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={caption ? `${title}. ${caption}` : title}
        accessibilityHint="Shows all of these stays"
        onPress={onPressTitle}
        style={styles.header}
      >
        <View style={styles.headerText}>
          <Text variant="rowTitle" accessibilityRole="header">
            {title}
          </Text>
          {caption ? (
            <Text variant="small" color="soft">
              {caption}
            </Text>
          ) : null}
        </View>
        <Icon name="chevron-right" size={24} color="ink" />
      </Pressable>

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
