import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

type Point = { latitude: number; longitude: number };
type Region = Point & { latitudeDelta: number; longitudeDelta: number };

/** What the screens ask of a map, in react-native-maps' words. */
export type MapViewProps = {
  testID?: string;
  style?: StyleProp<ViewStyle>;
  initialRegion?: Region;
  onRegionChangeComplete?: (region: Region) => void;
  onPress?: (e: { nativeEvent: { action?: string } }) => void;
  /** False for a still picture of the area. */
  scrollEnabled?: boolean;
  children?: ReactNode;
};
export type MarkerProps = {
  coordinate: Point;
  onPress?: () => void;
  accessibilityLabel?: string;
  zIndex?: number;
  children?: ReactNode;
};
export type CircleProps = {
  center: Point;
  radius: number;
  strokeColor: string;
  fillColor: string;
};
