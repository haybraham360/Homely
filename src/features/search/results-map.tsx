// The map view of Results (docs/07, Map): price pins for exactly the stays the list has
// loaded, grouped where they overlap, with the same stays in a pull-up sheet.
// Pins sit on each stay's public, moved point; the exact address is never sent to the app.
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import type { ResolvedFilters } from '@/lib/search-contract';
import { formatNaira } from '@/lib/money';
import { colors, floatShadow, radius, screenMargin, space } from '@/theme';
import { Button } from '@/ui/button';
import { PricePin } from '@/ui/price-pin';
import { ResultsSheet, type SheetHeight } from '@/ui/results-sheet';
import { StayCard } from '@/ui/stay-card';
import { Text } from '@/ui/text';

import type { ListingRow } from './api';
import {
  boundsOf,
  groupPins,
  movedEnough,
  pinPrice,
  regionFor,
  type Bounds,
  type PinGroup,
  type Region,
} from './map';
import { toStayCard } from './present';

export const APPROXIMATE = 'Locations are approximate until you book.';

type Props = {
  listings: ListingRow[];
  filters: ResolvedFilters;
  /** The count line, such as "3 stays, best match first". */
  title: string;
  searching: boolean;
  onSearchArea: (bounds: Bounds) => void;
  onOpenStay: (id: string) => void;
  onEndReached: () => void;
};

const SheetCard = memo(function SheetCard({
  item,
  filters,
  onOpen,
}: {
  item: ListingRow;
  filters: ResolvedFilters;
  onOpen: (id: string) => void;
}) {
  const stay = useMemo(() => toStayCard(item, filters), [item, filters]);
  return (
    <View style={styles.card}>
      <StayCard stay={stay} onPress={() => onOpen(item.id)} />
    </View>
  );
});

function GroupPin({ count }: { count: number }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={styles.group}
    >
      <Text variant="smallStrong" color="white" maxFontSizeMultiplier={1.3}>
        {count} stays
      </Text>
    </View>
  );
}

export function ResultsMap({
  listings,
  filters,
  title,
  searching,
  onSearchArea,
  onOpenStay,
  onEndReached,
}: Props) {
  const mapRef = useRef<MapView>(null);
  const listRef = useRef<FlatList<ListingRow>>(null);
  // Fitted to the stays once, when the map opens. After that the person moves it.
  const [start] = useState<Region>(() => regionFor(listings));
  const [region, setRegion] = useState<Region>(start);
  // Where the last search looked, so "Search this area" shows only after a real move.
  const [searchedAt, setSearchedAt] = useState<Region>(start);
  const [selected, setSelected] = useState<string | null>(null);
  const [height, setHeight] = useState<SheetHeight>('peek');

  const groups = useMemo(() => groupPins(listings, region), [listings, region]);
  const byId = useMemo(() => new Map(listings.map((l) => [l.id, l])), [listings]);
  const showSearchArea = !searching && movedEnough(searchedAt, region);

  function select(id: string) {
    setSelected(id);
    if (height === 'peek') setHeight('half');
    const index = listings.findIndex((l) => l.id === id);
    if (index >= 0) listRef.current?.scrollToIndex({ index, animated: true });
  }

  function zoomInto(group: PinGroup) {
    mapRef.current?.animateToRegion({
      latitude: group.latitude,
      longitude: group.longitude,
      latitudeDelta: region.latitudeDelta / 4,
      longitudeDelta: region.longitudeDelta / 4,
    });
  }

  // Scrolling the sheet moves the selection to the stay at the top. Made once: FlatList
  // does not allow this handler to change.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: { key: string }[] }) => {
    const top = viewableItems[0];
    if (top) setSelected(String(top.key));
  });

  const renderItem = useCallback(
    ({ item }: { item: ListingRow }) => (
      <SheetCard item={item} filters={filters} onOpen={onOpenStay} />
    ),
    [filters, onOpenStay],
  );

  return (
    <View style={styles.wrap}>
      <MapView
        ref={mapRef}
        testID="results-map"
        style={StyleSheet.absoluteFill}
        initialRegion={start}
        onRegionChangeComplete={(r) => setRegion(r)}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        // Everything on the map is also in the list, which screen readers use instead.
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {groups.map((g) => {
          if (g.ids.length > 1) {
            return (
              <Marker
                key={g.key}
                coordinate={{ latitude: g.latitude, longitude: g.longitude }}
                onPress={() => zoomInto(g)}
                accessibilityLabel={`${g.ids.length} stays here. Zoom in`}
              >
                <GroupPin count={g.ids.length} />
              </Marker>
            );
          }
          const row = byId.get(g.ids[0]!)!;
          const price = pinPrice(row);
          return (
            <Marker
              key={g.key}
              coordinate={{ latitude: row.public_lat, longitude: row.public_lng }}
              onPress={() => select(row.id)}
              accessibilityLabel={`${row.title}, ${formatNaira(price)}`}
              zIndex={selected === row.id ? 2 : 1}
            >
              <PricePin priceKobo={price} selected={selected === row.id} />
            </Marker>
          );
        })}
      </MapView>

      <View style={styles.top} pointerEvents="box-none">
        <View style={styles.approx}>
          <Text variant="small">{APPROXIMATE}</Text>
        </View>
        {showSearchArea ? (
          <Button
            label="Search this area"
            icon="search"
            hint="Shows stays inside the map you can see"
            onPress={() => {
              setSearchedAt(region);
              setSelected(null);
              onSearchArea(boundsOf(region));
            }}
          />
        ) : null}
      </View>

      <ResultsSheet
        title={searching ? 'Searching' : title}
        height={height}
        onHeightChange={setHeight}
      >
        <FlatList
          ref={listRef}
          data={listings}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.6}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onScrollToIndexFailed={() => undefined}
          initialNumToRender={3}
          windowSize={5}
        />
      </ResultsSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  top: {
    position: 'absolute',
    top: space.s,
    left: screenMargin,
    right: screenMargin,
    alignItems: 'center',
    gap: space.s,
  },
  approx: {
    backgroundColor: colors.white,
    borderRadius: radius.round,
    paddingHorizontal: space.m,
    paddingVertical: space.xs,
    ...floatShadow,
  },
  group: {
    backgroundColor: colors.indigo,
    borderRadius: radius.round,
    paddingHorizontal: space.m,
    paddingVertical: space.xs + 2,
    ...floatShadow,
    borderWidth: 1.5,
    borderColor: colors.white,
  },
  card: { paddingHorizontal: screenMargin, paddingBottom: space.xl },
});
