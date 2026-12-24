// Explore (docs/07): the search bar stays on top, rows of stays slide sideways under it.
// Rows send filters only, so they never call Claude. The last rows are kept on the phone,
// so the screen is never blank on a weak network.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { z } from 'zod';

import { postSearch, SearchError, type SearchErrorCode } from '@/features/search/api';
import { PlacesPending } from '@/features/search/editors';
import { usePlaces } from '@/features/search/hooks';
import { searchKeys } from '@/features/search/keys';
import { errorWords, toStayCard } from '@/features/search/present';
import { todayInLagos } from '@/lib/dates';
import { isSaved, useSaveToggle } from '@/features/saved/hooks';
import { stayHref } from '@/features/stay/stay-params';
import { readStored, writeStored } from '@/lib/device-store';
import { colors, hairline, minTouch, screenMargin, space } from '@/theme';
import { Button } from '@/ui/button';
import { EditorSheet } from '@/ui/editor-sheet';
import { Icon } from '@/ui/icon';
import { Notice } from '@/ui/notice';
import { SearchBar } from '@/ui/search-bar';
import type { StayCardData } from '@/ui/stay-card';
import { StayShelf } from '@/ui/stay-shelf';
import { Text } from '@/ui/text';

import { homeRows, MIN_ROW_STAYS, rowRequest, type City, type HomeRow } from './rows';

const LAGOS: City = { slug: 'lagos', name: 'Lagos' };
const CITY_KEY = 'homely.city';
const SNAPSHOT_KEY = 'homely.home-rows';

const CitySchema = z.object({ slug: z.string(), name: z.string() });
const CardSchema = z.object({
  id: z.string(),
  title: z.string(),
  details: z.string(),
  photos: z.array(
    z.object({
      uri: z.string().nullable(),
      sizes: z
        .array(z.object({ uri: z.string(), width: z.number(), height: z.number() }))
        .optional(),
      alt: z.string().optional(),
    }),
  ),
  price: z.string(),
  priceCaption: z.string(),
  sample: z.boolean().optional(),
});
/** `key` is the row's filters, so a saved row is shown only for the same dates and city. */
const RowSnapshotSchema = z.object({
  key: z.string(),
  total: z.number(),
  stays: z.array(CardSchema),
});
const SnapshotSchema = z.object({
  city: z.string(),
  rows: z.record(z.string(), RowSnapshotSchema),
});
type RowSnapshot = z.infer<typeof RowSnapshotSchema>;

function Row({
  row,
  saved,
  onLoaded,
}: {
  row: HomeRow;
  saved: RowSnapshot | undefined;
  onLoaded: (id: string, value: RowSnapshot | SearchErrorCode) => void;
}) {
  const key = JSON.stringify(row.filters);
  const heart = useSaveToggle();
  const query = useQuery({
    queryKey: searchKeys.row(row.filters),
    queryFn: async (): Promise<RowSnapshot> => {
      const result = await postSearch(rowRequest(row));
      return {
        key,
        total: result.total,
        stays: result.listings.map((l) => toStayCard(l, result.filters, 'compact')),
      };
    },
  });
  // With no connection, TanStack pauses the request instead of failing it.
  const paused = query.fetchStatus === 'paused' && !query.data;
  const failed: SearchErrorCode | null = query.isError
    ? query.error instanceof SearchError
      ? query.error.code
      : 'unavailable'
    : paused
      ? 'offline'
      : null;

  useEffect(() => {
    if (query.data) onLoaded(row.id, query.data);
    else if (failed) onLoaded(row.id, failed);
  }, [query.data, failed, row.id, onLoaded]);

  const value = query.data ?? (saved?.key === key ? saved : undefined);
  if (!value && failed) return null;
  if (value && value.total < MIN_ROW_STAYS) return null;
  return (
    <StayShelf
      title={row.title}
      caption={row.caption ?? undefined}
      stays={((value?.stays ?? []) as StayCardData[]).map((stay) => ({
        ...stay,
        saved: isSaved(heart.savedIds, stay.id),
      }))}
      onToggleSave={(id) => heart.toggle(id, !isSaved(heart.savedIds, id))}
      loading={!value}
      onPressTitle={() =>
        router.push({ pathname: '/results', params: { filters: JSON.stringify(row.filters) } })
      }
      onPressStay={(id) => router.push(stayHref(id, row.filters))}
    />
  );
}

export function ExploreScreen() {
  const [city, setCity] = useState<City>(LAGOS);
  const [snapshot, setSnapshot] = useState<Record<string, RowSnapshot>>({});
  const [states, setStates] = useState<Record<string, 'ok' | SearchErrorCode>>({});
  const [choosing, setChoosing] = useState(false);
  // Rows wait for the saved city, so they don't load Lagos first by mistake.
  const [ready, setReady] = useState(false);
  const today = todayInLagos();
  const places = usePlaces();
  const queryClient = useQueryClient();
  const cities = (places.data ?? []).filter((p) => p.kind === 'city');
  const rows = homeRows(city, today);

  useEffect(() => {
    let live = true;
    void (async () => {
      const storedCity = await readStored(CITY_KEY, CitySchema);
      const stored = await readStored(SNAPSHOT_KEY, SnapshotSchema);
      if (!live) return;
      const chosen = storedCity ?? LAGOS;
      setCity(chosen);
      if (stored && stored.city === chosen.slug) setSnapshot(stored.rows);
      setReady(true);
    })();
    return () => {
      live = false;
    };
  }, []);

  const onLoaded = useCallback(
    (id: string, value: RowSnapshot | SearchErrorCode) => {
      setStates((s) => ({ ...s, [id]: typeof value === 'string' ? value : 'ok' }));
      if (typeof value === 'string') return;
      setSnapshot((s) => {
        const next = { ...s, [id]: value };
        void writeStored(SNAPSHOT_KEY, { city: city.slug, rows: next });
        return next;
      });
    },
    [city.slug],
  );

  function chooseCity(next: City) {
    setChoosing(false);
    if (next.slug === city.slug) return;
    setCity(next);
    setSnapshot({});
    setStates({});
    void writeStored(CITY_KEY, next);
  }

  const failures = rows.map((r) => states[r.id]).filter((v) => v !== undefined && v !== 'ok');
  const allFailed =
    failures.length === rows.length &&
    rows.every((r) => snapshot[r.id]?.key !== JSON.stringify(r.filters));
  // Offline first, as it is the most likely and the most useful to know.
  const failure: SearchErrorCode = failures.includes('offline')
    ? 'offline'
    : ((failures[0] as SearchErrorCode | undefined) ?? 'unavailable');
  const allEmpty = rows.every((r) => {
    const value = snapshot[r.id];
    return states[r.id] === 'ok' && value !== undefined && value.total < MIN_ROW_STAYS;
  });

  // What failed stays on screen until a row loads: offline, nothing would put it back.
  const loadAgain = () => void queryClient.refetchQueries({ queryKey: ['search', 'row'] });

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      <View style={styles.bar}>
        <SearchBar
          onPress={() => router.push('/search')}
          example="Quiet 2-bed in Lekki, constant light"
        />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Showing stays in ${city.name}`}
          accessibilityHint="Choose another city"
          onPress={() => setChoosing(true)}
          style={styles.city}
        >
          <Text variant="smallStrong">Stays in {city.name}</Text>
          <Icon name="chevron-down" size={18} tint={colors.mid} />
          <Text variant="small" color="mid">
            Change
          </Text>
        </Pressable>

        {allFailed ? (
          <View style={styles.margin}>
            <Notice
              tone="error"
              title={errorWords(failure).title}
              messages={errorWords(failure).message}
              action={{
                label: 'Try again',
                onPress: loadAgain,
              }}
            />
          </View>
        ) : failures.length > 0 ? (
          <View style={styles.margin}>
            <Notice
              tone="warning"
              messages={
                failure === 'offline'
                  ? "You're offline. These are the stays we last loaded."
                  : "Some stays didn't load."
              }
              action={{ label: 'Try again', onPress: loadAgain }}
            />
          </View>
        ) : null}

        {allEmpty ? (
          <View style={styles.margin}>
            <Notice messages={`We don't have many stays in ${city.name} yet. Try another city.`} />
          </View>
        ) : null}

        {(ready ? rows : []).map((row) => (
          <Row
            key={`${city.slug}:${row.id}`}
            row={row}
            saved={snapshot[row.id]}
            onLoaded={onLoaded}
          />
        ))}
      </ScrollView>

      <EditorSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        title="Choose a city"
        primaryLabel="Close"
        onPrimary={() => setChoosing(false)}
      >
        {places.isPending ? <PlacesPending paused={places.fetchStatus === 'paused'} /> : null}
        {places.isError ? (
          <Text color="soft">
            {
              errorWords(places.error instanceof SearchError ? places.error.code : 'unavailable')
                .message
            }
          </Text>
        ) : null}
        {(cities.length > 0 ? cities : [LAGOS]).map((c) => (
          <Pressable
            key={c.slug}
            accessibilityRole="radio"
            accessibilityLabel={c.name}
            accessibilityState={{ checked: c.slug === city.slug }}
            aria-checked={c.slug === city.slug}
            onPress={() => chooseCity({ slug: c.slug, name: c.name })}
            style={styles.option}
          >
            <Text variant={c.slug === city.slug ? 'bodyStrong' : 'body'}>{c.name}</Text>
            {c.slug === city.slug ? <Icon name="check" size={20} tint={colors.indigo} /> : null}
          </Pressable>
        ))}
        {places.isError ? (
          <Button label="Try again" variant="quiet" onPress={() => void places.refetch()} />
        ) : null}
      </EditorSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.white },
  bar: {
    paddingHorizontal: screenMargin,
    paddingTop: space.s,
    paddingBottom: space.m,
    backgroundColor: colors.white,
  },
  content: { paddingBottom: space.xxxl, gap: space.xxl },
  margin: { paddingHorizontal: screenMargin },
  city: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs,
    minHeight: minTouch,
    paddingHorizontal: screenMargin,
  },
  option: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: hairline,
    borderBottomColor: colors.pale,
  },
});
