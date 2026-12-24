// The same map parts for browsers, where react-native-maps can't draw: Leaflet with OpenStreetMap
// pictures. Only what results-map.tsx and stay-map.tsx use. The credit line must stay visible
// (https://operations.osmfoundation.org/policies/tiles/).
import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';

type Point = { latitude: number; longitude: number };
type Region = Point & { latitudeDelta: number; longitudeDelta: number };
export type MapPressEvent = { nativeEvent: { action?: string } };

type MapHandle = { animateToRegion: (region: Region, ms?: number) => void };
type MapProps = {
  ref?: Ref<MapHandle>;
  testID?: string;
  initialRegion: Region;
  onRegionChangeComplete?: (region: Region) => void;
  onPress?: (e: MapPressEvent) => void;
  /** False for a still picture of the area. */
  scrollEnabled?: boolean;
  children?: ReactNode;
};

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
/** Keeps the credit above the closed results sheet. */
const ABOVE_SHEET = '96px';

const OnMap = createContext<L.Map | null>(null);

function boundsOf(r: Region): L.LatLngBoundsExpression {
  return [
    [r.latitude - r.latitudeDelta / 2, r.longitude - r.longitudeDelta / 2],
    [r.latitude + r.latitudeDelta / 2, r.longitude + r.longitudeDelta / 2],
  ];
}

export default function MapView({
  ref,
  testID,
  initialRegion,
  onRegionChangeComplete,
  onPress,
  scrollEnabled = true,
  children,
}: MapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);

  const moved = useEffectEvent((m: L.Map) => {
    const b = m.getBounds();
    const c = b.getCenter();
    onRegionChangeComplete?.({
      latitude: c.lat,
      longitude: c.lng,
      latitudeDelta: b.getNorth() - b.getSouth(),
      longitudeDelta: b.getEast() - b.getWest(),
    });
  });
  const pressed = useEffectEvent(() => onPress?.({ nativeEvent: {} }));
  const begin = useEffectEvent((m: L.Map) => {
    m.fitBounds(boundsOf(initialRegion), { animate: false });
  });

  useEffect(() => {
    const m = L.map(box.current!, {
      zoomControl: false,
      keyboard: false,
      dragging: scrollEnabled,
      scrollWheelZoom: scrollEnabled,
      doubleClickZoom: scrollEnabled,
      touchZoom: scrollEnabled,
      boxZoom: false,
    });
    m.attributionControl.setPrefix(false);
    if (scrollEnabled) m.attributionControl.getContainer()!.style.marginBottom = ABOVE_SHEET;
    L.tileLayer(TILES, { maxZoom: 19, attribution: CREDIT }).addTo(m);
    m.on('moveend', () => moved(m));
    m.on('click', () => pressed());
    begin(m);
    // The page may still be sliding in, or the window may change size.
    const watch = new ResizeObserver(() => m.invalidateSize({ animate: false }));
    watch.observe(box.current!);
    // The map is made by Leaflet, outside React, so its pins wait for it.
    setMap(m);
    return () => {
      watch.disconnect();
      m.remove();
    };
  }, [scrollEnabled]);

  useImperativeHandle(
    ref,
    () => ({
      animateToRegion: (region, ms = 500) =>
        map?.fitBounds(boundsOf(region), { animate: ms > 0, duration: ms / 1000 }),
    }),
    [map],
  );

  return (
    <div
      ref={box}
      data-testid={testID}
      // Its own layer: Leaflet stacks its parts high, and they must stay under the sheet.
      style={{ position: 'absolute', inset: 0, zIndex: 0, isolation: 'isolate' }}
    >
      <OnMap value={map}>{children}</OnMap>
    </div>
  );
}

type MarkerProps = {
  coordinate: Point;
  onPress?: () => void;
  accessibilityLabel?: string;
  zIndex?: number;
  children?: ReactNode;
};

/** Any view, standing on its point as on the phone. */
export function Marker({
  coordinate,
  onPress,
  accessibilityLabel,
  zIndex = 0,
  children,
}: MarkerProps) {
  const map = use(OnMap);
  const [spot] = useState(() => {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;transform:translate(-50%,-100%);width:max-content';
    return el;
  });
  const pin = useRef<L.Marker | null>(null);
  const pressed = useEffectEvent(() => onPress?.());
  const { latitude, longitude } = coordinate;

  useEffect(() => {
    if (!map) return;
    const marker = L.marker([0, 0], {
      icon: L.divIcon({ html: spot, className: '', iconSize: [0, 0] }),
      keyboard: false,
    });
    marker.on('click', () => pressed());
    pin.current = marker;
    marker.addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, spot]);
  useEffect(() => {
    pin.current?.setLatLng([latitude, longitude]).setZIndexOffset(zIndex * 1000);
  }, [map, latitude, longitude, zIndex]);

  // Leaflet hears only taps, so the Tab, Enter and Space keys are answered here.
  useEffect(() => {
    if (!accessibilityLabel) return;
    spot.setAttribute('tabindex', '0');
    spot.setAttribute('role', 'button');
    spot.setAttribute('aria-label', accessibilityLabel);
  }, [spot, accessibilityLabel]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      pressed();
    };
    spot.addEventListener('keydown', key);
    return () => spot.removeEventListener('keydown', key);
  }, [spot]);

  return createPortal(children, spot);
}

type CircleProps = { center: Point; radius: number; strokeColor: string; fillColor: string };

export function Circle({ center, radius, strokeColor, fillColor }: CircleProps) {
  const map = use(OnMap);
  const { latitude, longitude } = center;
  useEffect(() => {
    if (!map) return;
    const circle = L.circle([latitude, longitude], {
      radius,
      color: strokeColor,
      weight: 1,
      fillColor,
      fillOpacity: 1,
      interactive: false,
    }).addTo(map);
    return () => {
      circle.remove();
    };
  }, [map, latitude, longitude, radius, strokeColor, fillColor]);
  return null;
}
