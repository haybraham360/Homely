import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { useOnline } from '@/lib/query';
import { colors, minTouch, radius, space } from '@/theme';

import { Icon } from './icon';
import { IconButton } from './icon-button';
import { Text } from './text';
import { useScrollEnd } from './use-scroll-end';

const WEB = Platform.OS === 'web';
/** A mouse can't swipe, so it gets arrows. */
const MOUSE = WEB && typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;

export type Photo = {
  /** null shows a plain placeholder. */
  uri: string | null;
  /** Several widths of the same photo. The phone loads the one that fits. */
  sizes?: { uri: string; width: number; height: number }[];
  /** What it shows, in words for screen readers. */
  alt?: string;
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
  /** Given the photo that was showing. */
  onPress?: (index: number) => void;
  /** Which photo to start at. */
  initialIndex?: number;
  /** 'contain' shows the whole photo: the full-screen viewer. */
  fit?: 'cover' | 'contain';
  saved?: boolean;
  onToggleSave?: () => void;
  /** False in home rows: one still photo, so a sideways swipe moves the row instead. */
  swipe?: boolean;
  /** Every photo, not only the first few: the stay page. */
  all?: boolean;
};

const MAX_PHOTOS = 5;
/** More dots than this say nothing: a count is shown instead. */
const MAX_DOTS = 8;

/** The plain placeholder when there is no photo, or it can't be loaded. */
function OnePhoto({ photo, fit }: { photo: Photo; fit: 'cover' | 'contain' }) {
  const [failed, setFailed] = useState(false);
  // Back online: a photo that couldn't load gets another chance.
  const online = useOnline();
  const [wasOnline, setWasOnline] = useState(online);
  if (online !== wasOnline) {
    setWasOnline(online);
    if (online) setFailed(false);
  }
  if (!photo.uri || failed) {
    return (
      <View style={styles.empty}>
        <Icon name="image" size={32} color="line" />
      </View>
    );
  }
  return (
    <Image
      source={photo.sizes ?? { uri: photo.uri }}
      recyclingKey={photo.uri}
      cachePolicy="memory-disk"
      placeholder={photo.blurhash ? { blurhash: photo.blurhash } : undefined}
      contentFit={fit}
      transition={0}
      onError={() => setFailed(true)}
      style={StyleSheet.absoluteFill}
    />
  );
}

/** Swipeable photos with dots and a heart. Swiping never opens the stay. */
export function PhotoSwiper({
  photos,
  title,
  aspectRatio = 4 / 3,
  active = true,
  onPress,
  saved,
  onToggleSave,
  swipe = true,
  all = false,
  initialIndex = 0,
  fit = 'cover',
}: Props) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(initialIndex);
  const list = useRef<FlatList<Photo>>(null);
  const shown = all ? photos : photos.slice(0, MAX_PHOTOS);
  const data = active ? shown : shown.slice(0, 1);
  const count = swipe ? shown.length : Math.min(1, shown.length);
  // If the list shrinks (card scrolled away), never point past its end.
  const current = Math.min(index, Math.max(0, data.length - 1));

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const scrollEnd = useScrollEnd((x) => {
    if (width > 0) setIndex(Math.round(x / width));
  });
  const goTo = (next: number) => {
    if (next < 0 || next >= data.length) return;
    list.current?.scrollToIndex({ index: next, animated: false });
    setIndex(next);
  };

  return (
    <View style={[styles.frame, { aspectRatio }]} onLayout={onLayout}>
      <View
        accessible
        accessibilityRole={swipe ? 'adjustable' : 'image'}
        accessibilityLabel={swipe ? `Photos of ${title}` : `Photo of ${title}`}
        accessibilityValue={
          swipe
            ? {
                text:
                  count > 0
                    ? [`Photo ${current + 1} of ${count}`, shown[current]?.alt]
                        .filter(Boolean)
                        .join('. ')
                    : 'No photos yet',
              }
            : undefined
        }
        accessibilityActions={
          swipe
            ? [{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]
            : [{ name: 'activate' }]
        }
        onAccessibilityAction={(e) => {
          const action = e.nativeEvent.actionName;
          if (action === 'increment') goTo(current + 1);
          if (action === 'decrement') goTo(current - 1);
          if (action === 'activate') onPress?.(current);
        }}
        style={StyleSheet.absoluteFill}
      >
        {!swipe ? (
          // Home rows: one photo, and only once the card has been on screen.
          <Pressable
            accessible={false}
            tabIndex={WEB ? -1 : undefined}
            onPress={() => onPress?.(0)}
            disabled={!onPress}
            style={StyleSheet.absoluteFill}
          >
            <OnePhoto photo={(active ? shown[0] : undefined) ?? { uri: null }} fit={fit} />
          </Pressable>
        ) : width > 0 ? (
          <FlatList
            ref={list}
            data={data.length > 0 ? data : [{ uri: null }]}
            keyExtractor={(_, i) => String(i)}
            horizontal
            // One at a time on a slow network: the next is ready, the rest wait.
            initialScrollIndex={current}
            initialNumToRender={1}
            maxToRenderPerBatch={1}
            windowSize={3}
            scrollEnabled={data.length > 1}
            pagingEnabled
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            {...scrollEnd}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            renderItem={({ item, index: at }) => (
              <Pressable
                accessible={false}
                // The stay page's photos open by keyboard; a card has its own button.
                tabIndex={WEB ? (all && at === current ? 0 : -1) : undefined}
                aria-label={WEB && all ? `Open photo ${at + 1} of ${count}` : undefined}
                onPress={() => onPress?.(at)}
                disabled={!onPress}
                style={{ width, height: width / aspectRatio }}
              >
                <OnePhoto key={item.uri} photo={item} fit={fit} />
              </Pressable>
            )}
          />
        ) : null}
      </View>

      {swipe && count > MAX_DOTS ? (
        <View
          style={styles.count}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text variant="small" color="white" tabular>
            {current + 1} of {count}
          </Text>
        </View>
      ) : swipe && count > 1 ? (
        <View style={styles.dots} pointerEvents="none">
          {shown.map((_, i) => (
            <View key={i} style={[styles.dot, i === current && styles.dotActive]} />
          ))}
        </View>
      ) : null}

      {MOUSE && swipe && current > 0 ? (
        <View style={[styles.arrow, styles.before]}>
          <IconButton
            icon="chevron-left"
            label="Previous photo"
            variant="floating"
            onPress={() => goTo(current - 1)}
          />
        </View>
      ) : null}
      {MOUSE && swipe && current < data.length - 1 ? (
        <View style={[styles.arrow, styles.after]}>
          <IconButton
            icon="chevron-right"
            label="Next photo"
            variant="floating"
            onPress={() => goTo(current + 1)}
          />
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
  count: {
    position: 'absolute',
    bottom: space.m,
    alignSelf: 'center',
    paddingHorizontal: space.m,
    paddingVertical: space.xs,
    borderRadius: radius.round,
    backgroundColor: colors.ink,
  },
  // A thin dark edge keeps white dots visible on pale photos.
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.round,
    backgroundColor: `${colors.white}99`,
    borderWidth: 1,
    borderColor: `${colors.ink}66`,
  },
  dotActive: { backgroundColor: colors.white },
  arrow: { position: 'absolute', top: '50%', marginTop: -minTouch / 2 },
  before: { left: space.xs },
  after: { right: space.xs },
  heart: { position: 'absolute', top: space.xs, right: space.xs },
});
