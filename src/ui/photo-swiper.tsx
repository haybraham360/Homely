import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { colors, radius, space } from '@/theme';

import { Icon } from './icon';
import { IconButton } from './icon-button';

export type Photo = {
  /** null shows a plain placeholder. */
  uri: string | null;
  /** Tiny blurred preview shown while the photo loads. */
  blurhash?: string;
};

type Props = {
  photos: Photo[];
  /** Used in screen reader words: "Photos of {title}". */
  title: string;
  /** Width divided by height. 4:3 in lists. */
  aspectRatio?: number;
  /** Load photos after the first only when the card is on screen. */
  active?: boolean;
  onPress?: () => void;
  saved?: boolean;
  onToggleSave?: () => void;
};

const MAX_PHOTOS = 5;

/** Swipeable photos with dots and a heart. Swiping never opens the stay. */
export function PhotoSwiper({
  photos,
  title,
  aspectRatio = 4 / 3,
  active = true,
  onPress,
  saved,
  onToggleSave,
}: Props) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Photo>>(null);
  const shown = photos.slice(0, MAX_PHOTOS);
  const data = active ? shown : shown.slice(0, 1);
  const count = shown.length;

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };
  const goTo = (next: number) => {
    if (next < 0 || next >= data.length) return;
    list.current?.scrollToIndex({ index: next, animated: false });
    setIndex(next);
  };

  return (
    <View style={[styles.frame, { aspectRatio }]} onLayout={onLayout}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Photos of ${title}`}
        accessibilityValue={{
          text: count > 0 ? `Photo ${index + 1} of ${count}` : 'No photos yet',
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={(e) => {
          const action = e.nativeEvent.actionName;
          if (action === 'increment') goTo(index + 1);
          if (action === 'decrement') goTo(index - 1);
          if (action === 'activate') onPress?.();
        }}
        style={StyleSheet.absoluteFill}
      >
        {width > 0 ? (
          <FlatList
            ref={list}
            data={data.length > 0 ? data : [{ uri: null }]}
            keyExtractor={(_, i) => String(i)}
            horizontal
            pagingEnabled
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onScrollEnd}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            renderItem={({ item }) => (
              <Pressable
                accessible={false}
                onPress={onPress}
                disabled={!onPress}
                style={{ width, height: '100%' }}
              >
                {item.uri ? (
                  <Image
                    source={{ uri: item.uri }}
                    placeholder={item.blurhash ? { blurhash: item.blurhash } : undefined}
                    contentFit="cover"
                    transition={0}
                    style={StyleSheet.absoluteFill}
                  />
                ) : (
                  <View style={styles.empty}>
                    <Icon name="image" size={32} color="line" />
                  </View>
                )}
              </Pressable>
            )}
          />
        ) : null}
      </View>

      {count > 1 ? (
        <View style={styles.dots} pointerEvents="none">
          {shown.map((_, i) => (
            <View key={i} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      ) : null}

      {onToggleSave ? (
        <View style={styles.heart}>
          <IconButton
            icon="heart"
            label={saved ? `Remove ${title} from saved` : `Save ${title}`}
            onPress={onToggleSave}
            selected={Boolean(saved)}
            variant="floating"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    borderRadius: radius.photo,
    overflow: 'hidden',
    backgroundColor: colors.mist,
  },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dots: {
    position: 'absolute',
    bottom: space.m,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  dot: { width: 7, height: 7, borderRadius: radius.round, backgroundColor: `${colors.white}99` },
  dotActive: { backgroundColor: colors.white },
  heart: { position: 'absolute', top: space.xs, right: space.xs },
});
