import { Platform, useWindowDimensions } from 'react-native';

/** The widest the app gets in a browser. The same number is in public/index.html. */
export const WEB_WIDTH = 480;

/** How wide the app is: the phone's screen, or its column in a wide browser window. */
export function useAppWidth(): number {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' ? Math.min(width, WEB_WIDTH) : width;
}
