// The same map parts for the installed Android app: MapLibre with OpenFreeMap, which need no key
// and no account (docs/13). Google's map stops the app when it has no key. Expo Go doesn't contain
// MapLibre, so there the map is Google's, as before. Only what results-map.tsx and stay-map.tsx use.
import { isRunningInExpoGo } from 'expo';
import { useImperativeHandle, useMemo, useRef, type ReactElement, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import type { CircleProps, MapViewProps, MarkerProps } from './map-parts';

type Region = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};
type Box = [west: number, south: number, east: number, north: number];
type Fit = { fitBounds: (box: Box, options: { duration: number }) => void };
type MapHandle = { animateToRegion: (region: Region, ms?: number) => void };

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
/** Keeps the credit button above the closed results sheet. */
const ABOVE_SHEET = 96;
const METRES_A_DEGREE = 111_320;
const CORNERS = 64;

// Loaded only where they work: each is missing something in the other's place.
/* eslint-disable @typescript-eslint/no-require-imports */
const free = () =>
  require('@maplibre/maplibre-react-native') as typeof import('@maplibre/maplibre-react-native');
const google = () => require('react-native-maps') as typeof import('react-native-maps');
/* eslint-enable @typescript-eslint/no-require-imports */

function boxOf(r: Region): Box {
  return [
    r.longitude - r.longitudeDelta / 2,
    r.latitude - r.latitudeDelta / 2,
    r.longitude + r.longitudeDelta / 2,
    r.latitude + r.latitudeDelta / 2,
  ];
}

function regionOf([west, south, east, north]: Box): Region {
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: north - south,
    longitudeDelta: east - west,
  };
}

export default function MapView({ ref, ...props }: MapViewProps & { ref?: Ref<MapHandle> }) {
  if (!isRunningInExpoGo()) return <FreeMap ref={ref} {...props} />;
  const Google = google().default;
  return <Google ref={ref as Ref<InstanceType<typeof Google>>} {...props} />;
}

function FreeMap({
  ref,
  testID,
  style,
  initialRegion,
  onRegionChangeComplete,
  onPress,
  scrollEnabled = true,
  children,
}: MapViewProps & { ref?: Ref<MapHandle> }) {
  const { Map, Camera } = free();
  const camera = useRef<Fit>(null);
  useImperativeHandle(
    ref,
    () => ({
      animateToRegion: (region, ms = 500) =>
        camera.current?.fitBounds(boxOf(region), { duration: ms }),
    }),
    [],
  );
  return (
    <Map
      testID={testID ?? 'map'}
      style={style ?? StyleSheet.absoluteFill}
      mapStyle={STYLE}
      // Drawn like any other view, so round corners and the sheet above it look right.
      androidView="texture"
      dragPan={scrollEnabled}
      touchZoom={scrollEnabled}
      doubleTapZoom={scrollEnabled}
      doubleTapHoldZoom={scrollEnabled}
      touchRotate={false}
      touchPitch={false}
      compass={false}
      logo={false}
      attribution
      attributionPosition={{ bottom: scrollEnabled ? ABOVE_SHEET : 8, right: 8 }}
      onRegionDidChange={(e) => onRegionChangeComplete?.(regionOf(e.nativeEvent.bounds))}
      onPress={() => onPress?.({ nativeEvent: {} })}
    >
      <Camera
        ref={camera as never}
        initialViewState={initialRegion ? { bounds: boxOf(initialRegion) } : undefined}
      />
      {children}
    </Map>
  );
}

export function Marker(props: MarkerProps) {
  if (isRunningInExpoGo()) {
    const Google = google().Marker;
    return <Google {...props} />;
  }
  const { coordinate, onPress, zIndex = 0, accessibilityLabel, children } = props;
  const { Marker: Pin } = free();
  return (
    <Pin
      lngLat={[coordinate.longitude, coordinate.latitude]}
      anchor="bottom"
      style={{ zIndex }}
      accessibilityLabel={accessibilityLabel}
      onPress={() => onPress?.()}
    >
      {children as ReactElement}
    </Pin>
  );
}

export function Circle(props: CircleProps) {
  if (isRunningInExpoGo()) {
    const Google = google().Circle;
    return <Google {...props} />;
  }
  return <Area {...props} />;
}

/** MapLibre's own circles are measured on the screen, so this one is drawn as a shape. */
function Area({ center, radius, strokeColor, fillColor }: CircleProps) {
  const { GeoJSONSource, Layer } = free();
  const { latitude, longitude } = center;
  const data = useMemo(() => {
    const up = radius / METRES_A_DEGREE;
    const across = up / Math.cos((latitude * Math.PI) / 180);
    const ring = Array.from({ length: CORNERS + 1 }, (_, i) => {
      const turn = ((i % CORNERS) / CORNERS) * 2 * Math.PI;
      return [longitude + across * Math.cos(turn), latitude + up * Math.sin(turn)];
    });
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'Polygon' as const, coordinates: [ring] },
    };
  }, [latitude, longitude, radius]);
  return (
    <GeoJSONSource id="area" data={data}>
      <Layer id="area-fill" type="fill" paint={{ 'fill-color': fillColor }} />
      <Layer id="area-edge" type="line" paint={{ 'line-color': strokeColor, 'line-width': 1 }} />
    </GeoJSONSource>
  );
}
