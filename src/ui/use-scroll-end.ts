import { useEffect, useRef } from 'react';
import { Platform, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

/** List props that say where a sideways swipe came to rest. */
export function useScrollEnd(onEnd: (x: number) => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  type E = NativeSyntheticEvent<NativeScrollEvent>;
  if (Platform.OS !== 'web') {
    return { onMomentumScrollEnd: (e: E) => onEnd(e.nativeEvent.contentOffset.x) };
  }
  // Browsers never say a swipe has ended: it has when the scrolling goes quiet.
  return {
    scrollEventThrottle: 16,
    onScroll: (e: E) => {
      const { x } = e.nativeEvent.contentOffset;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => onEnd(x), 120);
    },
  };
}
