// "Where you'll be": a still map with a circle, never a pin on the house. The point is the
// stay's public, moved location (docs/04); the exact address is shown only after booking.
import { StyleSheet, View } from 'react-native';
import MapView, { Circle } from 'react-native-maps';

import { colors, mapAreaFill, radius, space } from '@/theme';
import { Text } from '@/ui/text';

const APPROXIMATE = 'Locations are approximate until you book.';

export function StayMap({ lat, lng, area }: { lat: number; lng: number; area: string | null }) {
  const label = `Map of the area around ${area ?? 'this stay'}. ${APPROXIMATE}`;
  return (
    <View style={styles.wrap}>
      <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.map}>
        <MapView
          style={StyleSheet.absoluteFill}
          initialRegion={{
            latitude: lat,
            longitude: lng,
            latitudeDelta: 0.03,
            longitudeDelta: 0.03,
          }}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <Circle
            center={{ latitude: lat, longitude: lng }}
            radius={600}
            strokeColor={colors.mid}
            fillColor={mapAreaFill}
          />
        </MapView>
      </View>
      <Text variant="small" color="soft">
        {APPROXIMATE}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.s },
  map: {
    height: 200,
    borderRadius: radius.photo,
    overflow: 'hidden',
    backgroundColor: colors.mist,
  },
});
