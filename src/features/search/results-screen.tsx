// Results (docs/07): the sentence bar on top, one Notice for every note, then stays, 20 at a time.
// Tapping a part opens its editor; edits and paging send filters only and never call Claude.
// Only the first typed request and a typed follow-up send text.
import { router, useLocalSearchParams } from 'expo-router';
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isSaved, useSaveToggle } from '@/features/saved/hooks';
import { stayHref } from '@/features/stay/stay-params';
import type { ResolvedFilters } from '@/lib/search-contract';
import { colors, minTouch, screenMargin, space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { IconButton } from '@/ui/icon-button';
import { MapButton } from '@/ui/map-button';
import { Notice } from '@/ui/notice';
import { RequestBox } from '@/ui/request-box';
import { SentenceBar, type SentencePiece } from '@/ui/sentence-bar';
import { StayCardSkeleton } from '@/ui/skeleton';
import { StayCard } from '@/ui/stay-card';
import { useAnnounce } from '@/ui/use-announce';
import { Text } from '@/ui/text';

import { SearchError, type ListingRow, type SearchResult } from './api';
import { unusedFields, FIELD_ORDER, usesField } from './edit';
import { FilterEditor, PartPicker, PlacesPending } from './editors';
import { usePlaces, useSearchResults, type SearchRequest } from './hooks';
import {
  countLine,
  errorWords,
  fieldOf,
  noticeLines,
  toPieces,
  toStayCard,
  type Field,
} from './present';
import { EMPTY_FILTERS } from './filters';
import { searchThisArea } from './map';
import { requestFromParams, type ResultsParams } from './results-params';
import { ResultsMap } from './results-map';

const NOT_A_SEARCH = 'Tell us about the stay you want, like "studio in Yaba for two nights".';
const MORE_FAILED = "We couldn't load more stays.";
const MORE_WAITING = "You're offline. More stays load when you're back.";
const noop = () => undefined;
const NOTHING_FOUND = 'No stay matches all of this. Change one of the yellow parts.';

function openStay(id: string, filters: ResolvedFilters) {
  router.push(stayHref(id, filters));
}

/** One result. Memoised, so scrolling and paging redraw only the cards that changed. */
const ResultCard = memo(function ResultCard({
  item,
  filters,
  active,
  saved,
  onToggleSave,
}: {
  item: ListingRow;
  filters: ResolvedFilters;
  active: boolean;
  saved: boolean;
  onToggleSave: (id: string, save: boolean) => void;
}) {
  const stay = useMemo(() => ({ ...toStayCard(item, filters), saved }), [item, filters, saved]);
  return (
    <View style={styles.item}>
      <StayCard
        stay={stay}
        active={active}
        onPress={() => openStay(item.id, filters)}
        onToggleSave={() => onToggleSave(item.id, !saved)}
      />
    </View>
  );
});

export function ResultsScreen() {
  const params = useLocalSearchParams<ResultsParams>();
  const [request, setRequest] = useState<SearchRequest | null>(() => requestFromParams(params));
  if (!request) {
    return (
      <SafeAreaView style={styles.page}>
        <ScrollView contentContainerStyle={styles.header}>
          <EmptyState
            icon="search"
            title="Start a search"
            message={NOT_A_SEARCH}
            action={{
              label: 'Search',
              // Text from a link is put in the box, never run until the person presses Search.
              onPress: () =>
                router.replace({
                  pathname: '/search',
                  params: params.text ? { text: params.text.slice(0, 300) } : {},
                }),
            }}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }
  return <Results request={request} setRequest={setRequest} />;
}

function Results({
  request,
  setRequest,
}: {
  request: SearchRequest;
  setRequest: (r: SearchRequest) => void;
}) {
  const query = useSearchResults(request);
  const places = usePlaces();
  const [editing, setEditing] = useState<Field | null>(null);
  const [picker, setPicker] = useState<'add' | 'all' | null>(null);
  const [followUp, setFollowUp] = useState('');
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [oneLine, setOneLine] = useState(false);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  // Which search the map last fitted itself to. "Search this area" keeps the person's view.
  const [mapFitKey, setMapFitKey] = useState(0);
  const [changed, setChanged] = useState<{ key: string; id: number } | undefined>();
  const [visible, setVisible] = useState<ReadonlySet<string>>(new Set());
  // The last answer that worked, so a failed change still shows a sentence to tap.
  const [lastGood, setLastGood] = useState<SearchResult | undefined>(undefined);
  const followUpRef = useRef<ComponentRef<typeof TextInput>>(null);
  const lastY = useRef(0);

  const first: SearchResult | undefined = query.data?.pages[0];
  // With no connection, TanStack pauses the request instead of failing it.
  const paused = query.fetchStatus === 'paused';
  // Asked for with no connection: what is on screen is still the search before it.
  const waiting = paused && (!first || query.isPlaceholderData);
  const searching = (query.isPending || query.isPlaceholderData) && !paused;
  const shown = first ?? lastGood;

  const listings: ListingRow[] = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages ?? [])
      .flatMap((p) => p.listings)
      .filter((l) => !seen.has(l.id) && seen.add(l.id));
  }, [query.data]);

  const filters = (waiting ? request.filters : null) ?? shown?.filters ?? request.filters;
  // While searching, show the guest's own words; otherwise the last sentence that worked.
  const pieces: SentencePiece[] =
    (searching || waiting) && request.text !== null
      ? [{ kind: 'text', text: request.text }]
      : shown
        ? toPieces(shown.sentence)
        : [{ kind: 'text', text: request.text ?? 'Searching' }];

  function run(next: Omit<SearchRequest, 'id'>, field?: Field, keepMapView = false) {
    if (!keepMapView) setMapFitKey(request.id + 1);
    setOneLine(false);
    lastY.current = 0;
    setEditing(null);
    setPicker(null);
    if (first) setLastGood(first);
    setRequest({ ...next, id: request.id + 1 });
    if (field) setChanged({ key: field, id: request.id + 1 });
  }

  function sendFollowUp() {
    const text = followUp.trim();
    if (!text) return;
    setFollowUp('');
    setFollowUpOpen(false);
    run({ text, filters });
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const y = e.nativeEvent.contentOffset.y;
    if (y > lastY.current + 8 && y > 60) setOneLine(true);
    else if (y < lastY.current - 8 || y <= 0) setOneLine(false);
    lastY.current = y;
  }

  const onViewable = useCallback(({ viewableItems }: { viewableItems: { key: string }[] }) => {
    setVisible(new Set(viewableItems.map((v) => String(v.key))));
  }, []);

  // Only the next page failed: the stays already here are fine, and it is said under them.
  const moreFailed = query.isFetchNextPageError;
  // The next page was asked for with no connection. It loads by itself once back online.
  const moreWaiting = paused && !waiting;
  const error = waiting
    ? 'offline'
    : moreFailed
      ? null
      : query.error instanceof SearchError
        ? query.error.code
        : query.isError
          ? 'unavailable'
          : null;

  // Tell screen reader users when a search starts and how it ended.
  useAnnounce(
    searching
      ? 'Searching'
      : error
        ? errorWords(error).title
        : first?.outcome === 'results'
          ? countLine(first.total, first.filters.sort)
          : first?.outcome === 'nothing_found'
            ? 'Nothing found'
            : undefined,
  );

  const heart = useSaveToggle();
  const renderItem = useCallback(
    ({ item }: { item: ListingRow }) =>
      first ? (
        <ResultCard
          item={item}
          filters={first.filters}
          active={visible.has(item.id)}
          saved={isSaved(heart.savedIds, item.id)}
          onToggleSave={heart.toggle}
        />
      ) : null,
    [first, visible, heart.savedIds, heart.toggle],
  );
  const cities = (places.data ?? []).filter((p) => p.kind === 'city');

  const header = (
    <View style={styles.header}>
      {error ? (
        <Notice
          tone={error === 'rate_limited' ? 'warning' : 'error'}
          title={errorWords(error).title}
          messages={errorWords(error).message}
          action={
            error === 'rate_limited'
              ? undefined
              : { label: 'Try again', onPress: () => void query.refetch() }
          }
        />
      ) : null}
      {first &&
      !waiting &&
      noticeLines(first).length > 0 &&
      first.outcome !== 'place_not_covered' ? (
        <Notice messages={noticeLines(first)} />
      ) : null}
      {first?.outcome === 'results' ? (
        <Text variant="small" color="soft" accessibilityRole="header">
          {countLine(first.total, first.filters.sort)}
        </Text>
      ) : null}
    </View>
  );

  function loadMore() {
    if (query.hasNextPage && !query.isFetchingNextPage && !paused) void query.fetchNextPage();
  }
  // At large text sizes the sentence would push the stays off the screen, so it scrolls by itself.
  const { height, fontScale } = useWindowDimensions();
  const Top = fontScale > 1.3 ? ScrollView : View;
  const resultFilters = first?.filters ?? null;
  const onOpenStayFromMap = useCallback(
    (id: string) => openStay(id, resultFilters ?? request.filters ?? EMPTY_FILTERS),
    [resultFilters, request.filters],
  );
  // The map stays up while a search runs and when an area has nothing, so it doesn't jump away.
  const mapActive =
    mode === 'map' &&
    (!error || (waiting && first !== undefined)) &&
    (searching || first?.outcome === 'results' || first?.outcome === 'nothing_found');
  const showMapButton =
    mapActive || (!searching && first?.outcome === 'results' && listings.length > 0);

  let body: ReactNode = null;
  if (waiting) {
    // The list, with the offline notice on top: never the last search's "Nothing found".
    body = null;
  } else if (searching) {
    body = (
      <View style={styles.header} importantForAccessibility="no-hide-descendants">
        <StayCardSkeleton />
        <StayCardSkeleton />
      </View>
    );
  } else if (first?.outcome === 'not_a_search') {
    body = (
      <ScrollView contentContainerStyle={styles.header}>
        <EmptyState
          icon="search"
          title="Tell us more"
          message={NOT_A_SEARCH}
          action={{ label: 'Type a search', onPress: () => setFollowUpOpen(true) }}
        />
      </ScrollView>
    );
  } else if (first?.outcome === 'nothing_found') {
    body = (
      <ScrollView contentContainerStyle={styles.header}>
        {noticeLines(first).length > 0 ? <Notice messages={noticeLines(first)} /> : null}
        <EmptyState
          icon="search"
          title="Nothing found"
          message={NOTHING_FOUND}
          action={{ label: 'Change search', onPress: () => setPicker('all') }}
        />
      </ScrollView>
    );
  } else if (first?.outcome === 'place_not_covered') {
    body = (
      <ScrollView contentContainerStyle={styles.header}>
        <Notice messages={noticeLines(first)} />
        {places.isPending ? <PlacesPending paused={places.fetchStatus === 'paused'} /> : null}
        {places.isError ? (
          <Button label="Show cities again" variant="quiet" onPress={() => void places.refetch()} />
        ) : null}
        <View style={styles.cities}>
          {cities.map((c) => (
            <Button
              key={c.slug}
              label={c.name}
              variant="quiet"
              hint="Searches this city instead"
              onPress={() =>
                run(
                  {
                    text: null,
                    filters: { ...first.filters, place_slugs: [c.slug], bounds: null },
                  },
                  'place',
                )
              }
            />
          ))}
        </View>
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      <Top
        style={Top === ScrollView ? { maxHeight: height * 0.4, flexGrow: 0 } : styles.top}
        {...(Top === ScrollView
          ? { contentContainerStyle: styles.top, keyboardShouldPersistTaps: 'handled' as const }
          : {})}
      >
        <View style={styles.barRow}>
          <IconButton icon="chevron-left" label="Back" onPress={() => router.back()} />
          <View style={styles.bar}>
            <SentenceBar
              pieces={pieces}
              oneLine={oneLine || mapActive}
              changed={changed}
              onPressPart={(key) => shown && setEditing(fieldOf(key))}
              onPressBackground={() => {
                setFollowUpOpen(true);
                setTimeout(() => followUpRef.current?.focus(), 50);
              }}
              onAdd={
                shown && filters && unusedFields(filters).length > 0
                  ? () => setPicker('add')
                  : undefined
              }
              onOpenAll={() => shown && setPicker('all')}
            />
          </View>
          <IconButton
            icon="edit-3"
            label="Search again by typing"
            onPress={() => {
              setFollowUpOpen(true);
              setTimeout(() => followUpRef.current?.focus(), 50);
            }}
          />
        </View>
        {followUpOpen ? (
          <RequestBox
            ref={followUpRef}
            value={followUp}
            onChangeText={setFollowUp}
            onSubmit={sendFollowUp}
            placeholder='Change something, like "add a gym"'
            label="Change something in your search"
            submitLabel="Update search"
            busy={query.isFetching && !query.isFetchingNextPage}
            maxLength={300}
          />
        ) : null}
      </Top>

      {mapActive && filters ? (
        <ResultsMap
          listings={listings}
          filters={filters}
          title={first ? countLine(first.total, first.filters.sort) : 'Searching'}
          total={first?.total ?? 0}
          notes={first && !searching ? noticeLines(first) : []}
          searching={searching}
          offline={paused}
          loadingMore={query.isFetchingNextPage}
          fitKey={mapFitKey}
          onSearchArea={(bounds) =>
            run({ text: null, filters: searchThisArea(filters, bounds) }, 'place', true)
          }
          onOpenStay={onOpenStayFromMap}
          moreLine={moreWaiting ? MORE_WAITING : moreFailed ? MORE_FAILED : null}
          onRetryMore={moreFailed && !moreWaiting ? loadMore : undefined}
          onEndReached={moreFailed ? noop : loadMore}
        />
      ) : (
        (body ?? (
          <FlatList
            testID="results-list"
            data={listings}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={header}
            renderItem={renderItem}
            extraData={visible}
            // After a failure it waits for "Try again", rather than asking at every scroll.
            onEndReached={moreFailed ? undefined : loadMore}
            onEndReachedThreshold={0.6}
            ListFooterComponent={
              query.isFetchingNextPage ? (
                <ActivityIndicator
                  accessibilityLabel="Loading more stays"
                  color={colors.indigo}
                  style={styles.more}
                />
              ) : moreWaiting ? (
                <View style={styles.header}>
                  <Notice messages={MORE_WAITING} />
                </View>
              ) : moreFailed ? (
                <View style={styles.header}>
                  <Notice
                    tone="error"
                    messages={MORE_FAILED}
                    action={{ label: 'Try again', onPress: loadMore }}
                  />
                </View>
              ) : undefined
            }
            onScroll={onScroll}
            scrollEventThrottle={32}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 20 }}
            initialNumToRender={3}
            windowSize={7}
            removeClippedSubviews
            contentContainerStyle={styles.list}
          />
        ))
      )}

      {showMapButton ? (
        <View
          style={[styles.mapButton, mapActive && styles.mapButtonOverSheet]}
          pointerEvents="box-none"
        >
          <MapButton
            label={mode === 'map' ? 'List' : 'Map'}
            icon={mode === 'map' ? 'list' : 'map'}
            onPress={() => setMode(mode === 'map' ? 'list' : 'map')}
          />
        </View>
      ) : null}

      {filters ? (
        <FilterEditor
          key={editing ?? 'closed'}
          field={editing}
          filters={filters}
          onClose={() => setEditing(null)}
          onApply={(next, field) => run({ text: null, filters: next }, field)}
        />
      ) : null}
      {filters ? (
        <PartPicker
          visible={picker !== null}
          title={picker === 'add' ? 'Add to your search' : 'Change search'}
          fields={
            picker === 'add'
              ? unusedFields(filters)
              : FIELD_ORDER.filter((f) => usesField(filters, f) || f === 'place')
          }
          onClose={() => setPicker(null)}
          onPick={(f) => {
            setPicker(null);
            setEditing(f);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.white },
  top: {
    paddingHorizontal: screenMargin,
    paddingBottom: space.s,
    gap: space.s,
    backgroundColor: colors.white,
  },
  barRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  bar: { flex: 1 },
  header: {
    gap: space.m,
    paddingHorizontal: screenMargin,
    paddingTop: space.m,
    paddingBottom: space.s,
  },
  cities: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  list: { paddingBottom: space.xxxl },
  item: { paddingHorizontal: screenMargin, paddingBottom: space.xxl },
  more: { margin: space.xl },
  mapButton: { position: 'absolute', bottom: space.xxl, left: 0, right: 0, alignItems: 'center' },
  // On the map, sit above the sheet's count line instead of covering it.
  mapButtonOverSheet: { bottom: minTouch * 2 },
});
