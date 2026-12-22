import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { colors, floatShadow, radius, space } from '@/theme';

import { Text } from './text';

export type SheetHeight = 'peek' | 'half' | 'full';

type Props = {
  /** Always visible, such as "3 stays in this area". */
  title: string;
  children: ReactNode;
  height: SheetHeight;
  onHeightChange: (height: SheetHeight) => void;
  /** Space kept clear at the top for the sentence bar. */
  topOffset?: number;
};

const ORDER: SheetHeight[] = ['peek', 'half', 'full'];
const HEADER_FALLBACK = 72;
const SNAP_MS = 250;

const spoken: Record<SheetHeight, string> = {
  peek: 'Showing the count only',
  half: 'Half open',
  full: 'Showing the full list',
};

/**
 * Results over the map, resting at three heights. Unlike the editor sheets it
 * never covers the whole screen, so the map stays usable behind it.
 */
export function ResultsSheet({ title, children, height, onHeightChange, topOffset = 0 }: Props) {
  const [area, setArea] = useState(0);
  // The count line grows with the text size, so the lowest height is measured, not fixed.
  const [headerHeight, setHeaderHeight] = useState(HEADER_FALLBACK);
  const placed = useRef(false);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const y = useSharedValue(0);
  const start = useSharedValue(0);

  const snaps = {
    full: topOffset,
    half: Math.round(area * 0.5),
    peek: Math.max(topOffset, area - headerHeight - insets.bottom),
  };
  const peekY = snaps.peek;
  const halfY = snaps.half;
  const fullY = snaps.full;

  useEffect(() => {
    if (area === 0) return;
    // The first placement is instant: nothing moves on its own.
    if (!placed.current) {
      placed.current = true;
      y.set(snaps[height]);
      return;
    }
    y.set(withTiming(snaps[height], { duration: reduceMotion ? 0 : SNAP_MS }));
    // snaps is derived from area, topOffset, headerHeight and insets, which are listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, area, topOffset, headerHeight, insets.bottom, reduceMotion, y]);

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onBegin: () => {
      'worklet';
      start.set(y.get());
    },
    onUpdate: (e) => {
      'worklet';
      y.set(Math.min(peekY, Math.max(fullY, start.get() + e.translationY)));
    },
    onDeactivate: (e) => {
      'worklet';
      const projected = y.get() + e.velocityY * 0.15;
      let best: SheetHeight = 'full';
      let bestY = fullY;
      if (Math.abs(halfY - projected) < Math.abs(bestY - projected)) {
        best = 'half';
        bestY = halfY;
      }
      if (Math.abs(peekY - projected) < Math.abs(bestY - projected)) {
        best = 'peek';
        bestY = peekY;
      }
      y.set(withTiming(bestY, { duration: reduceMotion ? 0 : SNAP_MS }));
      scheduleOnRN(onHeightChange, best);
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  // The part of the sheet below the screen edge, kept clear so the last stays can be reached.
  const bodyStyle = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, y.get() - topOffset) + insets.bottom,
  }));

  const step = (by: number) => {
    const next = ORDER[ORDER.indexOf(height) + by];
    if (next) onHeightChange(next);
  };

  return (
    <View
      testID="results-sheet-area"
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      onLayout={(e: LayoutChangeEvent) => setArea(e.nativeEvent.layout.height)}
    >
      {area > 0 ? (
        <Animated.View style={[styles.sheet, { height: area - topOffset }, sheetStyle]}>
          <GestureDetector gesture={pan}>
            <View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={`Results. ${title}`}
              accessibilityValue={{ text: spoken[height] }}
              accessibilityHint={
                Platform.OS === 'ios' ? 'Swipe up or down to show more or less' : undefined
              }
              onLayout={(e: LayoutChangeEvent) =>
                setHeaderHeight(Math.ceil(e.nativeEvent.layout.height))
              }
              accessibilityActions={[
                { name: 'increment' },
                { name: 'decrement' },
                { name: 'activate' },
              ]}
              onAccessibilityAction={(e) => {
                const action = e.nativeEvent.actionName;
                if (action === 'increment') step(1);
                if (action === 'decrement') step(-1);
                if (action === 'activate') onHeightChange(height === 'full' ? 'half' : 'full');
              }}
              style={styles.header}
            >
              <View style={styles.grab} />
              <Text variant="heading" align="center">
                {title}
              </Text>
            </View>
          </GestureDetector>
          <Animated.View
            style={[styles.body, bodyStyle]}
            accessibilityElementsHidden={height === 'peek'}
            importantForAccessibility={height === 'peek' ? 'no-hide-descendants' : 'auto'}
          >
            {children}
          </Animated.View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    ...floatShadow,
  },
  header: { paddingTop: space.s, paddingBottom: space.m, gap: space.m, minHeight: 64 },
  grab: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: radius.round,
    backgroundColor: colors.line,
  },
  body: { flex: 1 },
});
