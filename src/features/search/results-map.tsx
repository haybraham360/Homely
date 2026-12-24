// The map view of Results (docs/07, Map): price pins for exactly the stays the list has
// loaded, grouped where they overlap, with the same stays in a pull-up sheet.
// Pins sit on each stay's public, moved point; the exact address is never sent to the app.
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { formatNaira } from '@/lib/money';
import type { ResolvedFilters } from '@/lib/search-contract';
import { colors, floatShadow, pin, radius, screenMargin, space } from '@/theme';
import { Button } from '@/ui/button';
import MapView, { Marker, type MapPressEvent } from '@/ui/map';
import { Notice } from '@/ui/notice';
import { PricePin } from '@/ui/price-pin';
import { ResultsSheet, type SheetHeight } from '@/ui/results-sheet';
import { isSaved, useSaveToggle } from '@/features/saved/hooks';
import { StayCard } from '@/ui/stay-card';
import { Text } from '@/ui/text';
import { useAppWidth } from '@/ui/use-app-width';

import type { ListingRow } from './api';
import {
  boundsOf,
  canZoomInto,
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
const OFFLINE = "You're offline. The map and prices load again when you're back.";
const NOTHING_HERE = 'Nothing matches here. Move the map or change your search.';

type Props = {
  listings: ListingRow[];
  filters: ResolvedFilters;
  /** The count line, such as "3 stays, best match first". */
  title: string;
  /** How many stays the search found; the map shows the ones loaded so far. */
  total: number;
  /** What was relaxed and other notes, the same lines the list shows. */
  notes: string[];
  searching: boolean;
  offline: boolean;
  loadingMore: boolean;
  /** Changes when a new search (not "Search this area") should refit the map. */
  fitKey: number;
  onSearchArea: (bounds: Bounds) => void;
  onOpenStay: (id: string) => void;
  onEndReached: () => void;
  /** Why the next stays aren't here, if they were asked for. */
  moreLine: string | null;
  onRetryMore?: () => void;
};

const SheetCard = memo(function SheetCard({
  item,
  filters,
  onOpen,
  width,
  saved,
  onToggleSave,
}: {
  item: ListingRow;
  filters: ResolvedFilters;
  onOpen: (id: string) => void;
  width?: number;
  saved: boolean;
  onToggleSave: (id: string, save: boolean) => void;
}) {
  const stay = useMemo(() => ({ ...toStayCard(item, filters), saved }), [item, filters, saved]);
  return (
    <View style={[styles.card, width ? { width } : null]}>
      <StayCard
        stay={stay}
        onPress={() => onOpen(item.id)}
        // Beside the map a shorter photo leaves room for the name and the total.
        photoRatio={width ? 2.2 : undefined}
        onToggleSave={() => onToggleSave(item.id, !saved)}
      />
    </View>
  );
});

/** Android redraws a pin all the time unless told to stop, so it stops once `looks` is drawn. */
function StillMarker({ looks, ...marker }: ComponentProps<typeof Marker> & { looks: string }) {
  const [drawn, setDrawn] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDrawn(looks), 500);
    return () => clearTimeout(timer);
  }, [looks]);
  return <Marker {...marker} tracksViewChanges={drawn !== looks} />;
}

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

function Pill({ children }: { children: string }) {
  return (
    <View style={styles.pill}>
      <Text variant="small" align="center">
        {children}
      </Text>
    </View>
  );
}

export function ResultsMap({
  listings,
  filters,
  title,
  total,
  notes,
  searching,
  offline,
  loadingMore,
  fitKey,
  onSearchArea,
  onOpenStay,
  onEndReached,
  moreLine: moreProblem,
  onRetryMore,
}: Props) {
  const width = useAppWidth();
  const moveMs = useReducedMotion() ? 0 : 500;
  const mapRef = useRef<MapView>(null);
  const pagerRef = useRef<FlatList<ListingRow>>(null);
  // Fitted to the stays when the map opens. After that the person moves it.
  const [start] = useState<Region>(() => regionFor(listings));
  const [region, setRegion] = useState<Region>(start);
  // The view a search last looked at, taken from what the map reports once it settles
  // (the map widens one side to fit the screen), so the button needs a real move.
  const [searchedAt, setSearchedAt] = useState<Region | null>(null);
  const fitting = useRef(true);
  const fittedKey = useRef(fitKey);
  const [selected, setSelected] = useState<string | null>(null);
  const [height, setHeight] = useState<SheetHeight>('peek');

  const byId = useMemo(() => new Map(listings.map((l) => [l.id, l])), [listings]);
  // A stay from an older search is no longer chosen.
  const chosen = selected !== null && byId.has(selected) ? selected : null;
  const chosenIndex = chosen ? listings.findIndex((l) => l.id === chosen) : -1;
  const groups = useMemo(() => groupPins(listings, region, chosen), [listings, region, chosen]);
  const showSearchArea =
    !searching && !offline && searchedAt !== null && movedEnough(searchedAt, region);

  // A new search (not "Search this area") moves the map to its stays once they arrive.
  useEffect(() => {
    // Offline, the stays here are still the old search's.
    if (searching || offline || fittedKey.current === fitKey) return;
    fittedKey.current = fitKey;
    if (listings.length === 0) return;
    fitting.current = true;
    mapRef.current?.animateToRegion(regionFor(listings), moveMs);
  }, [fitKey, searching, offline, listings, moveMs]);

  // Keep the chosen stay's card in view when a pin is tapped.
  useEffect(() => {
    if (chosenIndex >= 0)
      pagerRef.current?.scrollToIndex({ index: chosenIndex, animated: moveMs > 0 });
  }, [chosenIndex, moveMs]);

  function choose(id: string) {
    setSelected(id);
    if (height === 'peek') setHeight('half');
  }

  function openGroup(group: PinGroup) {
    if (!canZoomInto(region)) {
      // At street level the stays can't be pulled apart: pick the first and swipe to the rest.
      choose(group.ids[0]!);
      return;
    }
    mapRef.current?.animateToRegion(
      {
        latitude: group.latitude,
        longitude: group.longitude,
        latitudeDelta: region.latitudeDelta / 4,
        longitudeDelta: region.longitudeDelta / 4,
      },
      moveMs,
    );
  }

  function onMapPress(e: MapPressEvent) {
    // Android also reports pin taps here.
    if (e.nativeEvent.action !== 'marker-press') setSelected(null);
  }

  const heart = useSaveToggle();
  const renderItem = useCallback(
    ({ item }: { item: ListingRow }) => (
      <SheetCard
        item={item}
        filters={filters}
        onOpen={onOpenStay}
        saved={isSaved(heart.savedIds, item.id)}
        onToggleSave={heart.toggle}
      />
    ),
    [filters, onOpenStay, heart.savedIds, heart.toggle],
  );
  const renderPage = useCallback(
    ({ item }: { item: ListingRow }) => (
      <SheetCard
        item={item}
        filters={filters}
        onOpen={onOpenStay}
        width={width}
        saved={isSaved(heart.savedIds, item.id)}
        onToggleSave={heart.toggle}
      />
    ),
    [filters, onOpenStay, width, heart.savedIds, heart.toggle],
  );

  const moreLine =
    listings.length < total
      ? `Showing ${listings.length} of ${total} on the map. Scroll the list to add more.`
      : null;

  return (
    <View style={styles.wrap}>
      <MapView
        ref={mapRef}
        testID="results-map"
        style={StyleSheet.absoluteFill}
        initialRegion={start}
        onRegionChangeComplete={(r) => {
          setRegion(r);
          if (fitting.current) {
            fitting.current = false;
            setSearchedAt(r);
          }
        }}
        onPress={onMapPress}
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
              <StillMarker
                key={g.key}
                looks={String(g.ids.length)}
                coordinate={{ latitude: g.latitude, longitude: g.longitude }}
                onPress={() => openGroup(g)}
                accessibilityLabel={`${g.ids.length} stays here`}
              >
                <GroupPin count={g.ids.length} />
              </StillMarker>
            );
          }
          const row = byId.get(g.ids[0]!)!;
          const price = pinPrice(row);
          return (
            <StillMarker
              key={g.key}
              looks={`${price} ${chosen === row.id}`}
              coordinate={{ latitude: row.public_lat, longitude: row.public_lng }}
              onPress={() => choose(row.id)}
              accessibilityLabel={`${row.title}, ${formatNaira(price)}`}
              zIndex={chosen === row.id ? 2 : 1}
            >
              <PricePin priceKobo={price} selected={chosen === row.id} />
            </StillMarker>
          );
        })}
      </MapView>

      <View style={styles.top} pointerEvents="box-none">
        <Pill>{APPROXIMATE}</Pill>
        {offline ? <Pill>{OFFLINE}</Pill> : null}
        {!searching && !offline && listings.length === 0 ? <Pill>{NOTHING_HERE}</Pill> : null}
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
        {notes.length > 0 ? (
          <View style={styles.notes}>
            <Notice messages={notes} />
          </View>
        ) : null}
        {chosen ? (
          <View>
            {/* The chosen stay, with its neighbours a swipe away; swiping moves the yellow pin. */}
            <FlatList
              ref={pagerRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              data={listings}
              keyExtractor={(item) => item.id}
              renderItem={renderPage}
              initialScrollIndex={Math.max(0, chosenIndex)}
              getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
              onMomentumScrollEnd={(e) => {
                const index = Math.round(e.nativeEvent.contentOffset.x / width);
                const next = listings[index];
                if (next) setSelected(next.id);
              }}
              initialNumToRender={1}
              windowSize={3}
            />
            <View style={styles.notes}>
              <Button variant="quiet" label="Show all stays" onPress={() => setSelected(null)} />
            </View>
          </View>
        ) : (
          <FlatList
            data={listings}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            ListHeaderComponent={
              moreLine ? (
                <View style={styles.notes}>
                  <Text variant="small" color="soft">
                    {moreLine}
                  </Text>
                </View>
              ) : undefined
            }
            ListFooterComponent={
              loadingMore ? (
                <ActivityIndicator
                  accessibilityLabel="Loading more stays"
                  color={colors.indigo}
                  style={styles.more}
                />
              ) : moreProblem ? (
                <View style={styles.notes}>
                  <Notice
                    messages={moreProblem}
                    action={onRetryMore ? { label: 'Try again', onPress: onRetryMore } : undefined}
                  />
                </View>
              ) : undefined
            }
            onEndReached={onEndReached}
            onEndReachedThreshold={0.6}
            initialNumToRender={3}
            windowSize={5}
          />
        )}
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
  pill: {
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
    paddingVertical: pin.paddingVertical,
    ...floatShadow,
    borderWidth: pin.border,
    borderColor: colors.white,
  },
  notes: { paddingHorizontal: screenMargin, paddingBottom: space.m },
  card: { paddingHorizontal: screenMargin, paddingBottom: space.xl },
  more: { margin: space.xl },
});
