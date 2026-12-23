// Results (docs/07): the sentence bar on top, one Notice for every note, then stays, 20 at a time.
// Tapping a part opens its editor; edits and paging send filters only and never call Claude.
// Only the first typed request and a typed follow-up send text.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ResolvedFilters } from '@/lib/search-contract';
import { colors, screenMargin, space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { IconButton } from '@/ui/icon-button';
import { Notice } from '@/ui/notice';
import { RequestBox } from '@/ui/request-box';
import { SentenceBar, type SentencePiece } from '@/ui/sentence-bar';
import { StayCardSkeleton } from '@/ui/skeleton';
import { StayCard } from '@/ui/stay-card';
import { Text } from '@/ui/text';

import { SearchError, type ListingRow, type SearchResult } from './api';
import { unusedFields, FIELD_ORDER, usesField } from './edit';
import { FilterEditor, PartPicker } from './editors';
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
import { addRecent } from './recent';

const NOT_A_SEARCH = 'Tell us about the stay you want, like "studio in Yaba for two nights".';
const NOTHING_FOUND = 'No stay matches all of this. Change one of the yellow parts.';

/** The first request comes from the route: typed text, or a home row's filters. */
export function requestFromParams(params: {
  text?: string;
  filters?: string;
}): SearchRequest | null {
  const text = params.text?.trim() || null;
  let filters: ResolvedFilters | null = null;
  if (params.filters) {
    try {
      const parsed = ResolvedFilters.safeParse(JSON.parse(params.filters));
      if (parsed.success) filters = parsed.data;
    } catch {
      filters = null;
    }
  }
  if (text === null && filters === null) return null;
  return { text: text?.slice(0, 300) ?? null, filters, id: 0 };
}

function openStay(id: string) {
  router.push({ pathname: '/stay/[id]', params: { id } });
}

export function ResultsScreen() {
  const params = useLocalSearchParams<{ text?: string; filters?: string }>();
  const [request, setRequest] = useState<SearchRequest | null>(() => requestFromParams(params));
  if (!request) {
    return (
      <SafeAreaView style={styles.page}>
        <EmptyState
          icon="search"
          title="Start a search"
          message={NOT_A_SEARCH}
          action={{ label: 'Search', onPress: () => router.replace('/search') }}
        />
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
  const [changed, setChanged] = useState<{ key: string; id: number } | undefined>();
  const [visible, setVisible] = useState<ReadonlySet<string>>(new Set());
  const followUpRef = useRef<ComponentRef<typeof TextInput>>(null);
  const lastY = useRef(0);

  const first: SearchResult | undefined = query.data?.pages[0];
  const searching = query.isPending || query.isPlaceholderData;

  const listings: ListingRow[] = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages ?? [])
      .flatMap((p) => p.listings)
      .filter((l) => !seen.has(l.id) && seen.add(l.id));
  }, [query.data]);

  const filters = first?.filters ?? request.filters;
  // While searching, show the guest's own words, or the last sentence for an edit.
  const pieces: SentencePiece[] =
    searching && request.text !== null
      ? [{ kind: 'text', text: request.text }]
      : first
        ? toPieces(first.sentence)
        : [{ kind: 'text', text: 'Searching' }];

  function run(next: Omit<SearchRequest, 'id'>, field?: Field) {
    setEditing(null);
    setPicker(null);
    setRequest({ ...next, id: request.id + 1 });
    if (field) setChanged({ key: field, id: request.id + 1 });
  }

  function sendFollowUp() {
    const text = followUp.trim();
    if (!text) return;
    void addRecent(text);
    setFollowUp('');
    setFollowUpOpen(false);
    run({ text, filters: first?.filters ?? request.filters });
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

  const error =
    query.error instanceof SearchError ? query.error.code : query.isError ? 'unavailable' : null;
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
      {first && noticeLines(first).length > 0 && first.outcome !== 'place_not_covered' ? (
        <Notice messages={noticeLines(first)} />
      ) : null}
      {first?.outcome === 'results' ? (
        <Text variant="small" color="soft" accessibilityRole="header">
          {countLine(first.total, first.filters.sort)}
        </Text>
      ) : null}
    </View>
  );

  let body: ReactNode = null;
  if (searching) {
    body = (
      <View
        style={styles.header}
        accessibilityLabel="Searching"
        accessibilityState={{ busy: true }}
      >
        <StayCardSkeleton />
        <StayCardSkeleton />
      </View>
    );
  } else if (first?.outcome === 'not_a_search') {
    body = (
      <EmptyState
        icon="search"
        title="Tell us more"
        message={NOT_A_SEARCH}
        action={{ label: 'Type a search', onPress: () => setFollowUpOpen(true) }}
      />
    );
  } else if (first?.outcome === 'nothing_found') {
    body = <EmptyState icon="search" title="Nothing found" message={NOTHING_FOUND} />;
  } else if (first?.outcome === 'place_not_covered') {
    body = (
      <View style={styles.header}>
        <Notice messages={noticeLines(first)} />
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
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      <View style={styles.top}>
        <View style={styles.barRow}>
          <IconButton icon="chevron-left" label="Back" onPress={() => router.back()} />
          <View style={styles.bar}>
            <SentenceBar
              pieces={pieces}
              oneLine={oneLine}
              changed={changed}
              onPressPart={(key) => first && setEditing(fieldOf(key))}
              onPressBackground={() => {
                setFollowUpOpen(true);
                setTimeout(() => followUpRef.current?.focus(), 50);
              }}
              onAdd={
                first && filters && unusedFields(filters).length > 0
                  ? () => setPicker('add')
                  : undefined
              }
              onOpenAll={() => first && setPicker('all')}
            />
          </View>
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
      </View>

      {body ?? (
        <FlatList
          data={listings}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={header}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <StayCard
                stay={toStayCard(item, first!.filters)}
                active={visible.has(item.id)}
                onPress={() => openStay(item.id)}
              />
            </View>
          )}
          onEndReached={() => {
            if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
          }}
          onEndReachedThreshold={0.6}
          ListFooterComponent={
            query.isFetchingNextPage ? (
              <ActivityIndicator
                accessibilityLabel="Loading more stays"
                color={colors.indigo}
                style={styles.more}
              />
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
      )}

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
});
