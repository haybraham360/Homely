import { act, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { Text, View } from 'react-native';

import MapView, { Circle, Marker } from '../map.android';

const mockFit = jest.fn();
const mockPlace = { expoGo: false };
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  isRunningInExpoGo: () => mockPlace.expoGo,
}));
jest.mock('@maplibre/maplibre-react-native', () => {
  const { createElement, useImperativeHandle } = jest.requireActual('react');
  const { View: Plain } = jest.requireActual('react-native');
  const part = (name: string) => (props: object) =>
    createElement(Plain, { testID: name, ...props });
  return {
    Map: part('map'),
    Marker: part('marker'),
    GeoJSONSource: part('source'),
    Layer: part('layer'),
    Camera: ({ ref, ...props }: { ref: unknown }) => {
      useImperativeHandle(ref, () => ({ fitBounds: mockFit }));
      return createElement(Plain, { testID: 'camera', ...props });
    },
  };
});

const LAGOS = { latitude: 6.5, longitude: 3.4, latitudeDelta: 0.2, longitudeDelta: 0.4 };
const near = (list: number[]) => list.map((n) => expect.closeTo(n, 6));

it('opens on the asked area, and says in our words where it moved to', async () => {
  const moved = jest.fn();
  await render(
    <MapView testID="results-map" initialRegion={LAGOS} onRegionChangeComplete={moved} />,
  );
  expect(screen.getByTestId('camera').props.initialViewState.bounds).toEqual(
    near([3.2, 6.4, 3.6, 6.6]),
  );
  await act(async () =>
    screen
      .getByTestId('results-map')
      .props.onRegionDidChange({ nativeEvent: { bounds: [3, 6, 4, 6.5] } }),
  );
  expect(moved).toHaveBeenCalledWith({
    latitude: 6.25,
    longitude: 3.5,
    latitudeDelta: 0.5,
    longitudeDelta: 1,
  });
});

it('moves when the screen asks, at once for people who turned motion off', async () => {
  const ref = createRef<{ animateToRegion: (r: typeof LAGOS, ms?: number) => void }>();
  await render(<MapView ref={ref as never} initialRegion={LAGOS} />);
  ref.current!.animateToRegion(LAGOS, 0);
  expect(mockFit).toHaveBeenCalledWith(near([3.2, 6.4, 3.6, 6.6]), { duration: 0 });
});

it('stands a pin on its point, and passes on a tap', async () => {
  const tapped = jest.fn();
  await render(
    <MapView initialRegion={LAGOS}>
      <Marker coordinate={{ latitude: 6.5, longitude: 3.4 }} zIndex={2} onPress={tapped}>
        <View>
          <Text>₦75k</Text>
        </View>
      </Marker>
    </MapView>,
  );
  const pin = screen.getByTestId('marker');
  expect(pin.props).toMatchObject({ lngLat: [3.4, 6.5], anchor: 'bottom' });
  await act(async () => pin.props.onPress());
  expect(tapped).toHaveBeenCalledTimes(1);
});

it('draws the area round a stay as wide as it says, in metres', async () => {
  await render(
    <MapView initialRegion={LAGOS} scrollEnabled={false}>
      <Circle
        center={{ latitude: 6.5, longitude: 3.4 }}
        radius={600}
        strokeColor="#111111"
        fillColor="#222222"
      />
    </MapView>,
  );
  const ring: [number, number][] = screen.getByTestId('source').props.data.geometry.coordinates[0];
  expect(ring[0]).toEqual(ring.at(-1));
  for (const [lng, lat] of ring) {
    const north = (lat - 6.5) * 111_320;
    const east = (lng - 3.4) * 111_320 * Math.cos((6.5 * Math.PI) / 180);
    expect(Math.hypot(north, east)).toBeCloseTo(600, 0);
  }
  // A still picture: it must not catch the finger that scrolls the page.
  expect(screen.getByTestId('map').props).toMatchObject({ dragPan: false, touchZoom: false });
});

it('uses the map Expo Go has when it runs there', async () => {
  mockPlace.expoGo = true;
  await render(<MapView testID="go" initialRegion={LAGOS} />);
  expect(screen.getByTestId('go').props.initialRegion).toEqual(LAGOS);
  expect(screen.queryByTestId('camera')).toBeNull();
  mockPlace.expoGo = false;
});
