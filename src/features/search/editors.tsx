// One editor sheet per part of the sentence (docs/07, Editors). Each edits a draft of the
// filters; "Show 3 stays" counts the draft after a 300 ms pause, without calling Claude.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { addDays, formatMonth, todayInLagos } from '@/lib/dates';
import { AMENITIES, PROPERTY_TYPES, VIBES, type ResolvedFilters } from '@/lib/search-contract';
import { AMENITY_WORDS, TYPE_WORDS, VIBE_WORDS } from '@/lib/search-words';
import { colors, hairline, minTouch, space } from '@/theme';
import { DateRangePicker } from '@/ui/date-range-picker';
import type { DateRange } from '@/ui/date-range';
import { EditorSheet } from '@/ui/editor-sheet';
import { Field as InputField } from '@/ui/field';
import { Icon } from '@/ui/icon';
import { Segmented } from '@/ui/segmented';
import { Loading } from '@/ui/skeleton';
import { Stepper } from '@/ui/stepper';
import { Text } from '@/ui/text';

import {
  clearField,
  FIELD_ORDER,
  flexibleWindow,
  koboToNairaText,
  nairaToKobo,
  setPrice,
  showLabel,
  usesField,
  type PriceBasis,
} from './edit';
import { usePlaces, useStayCount, type Place } from './hooks';
import { FIELD_LABELS, type Field } from './present';

type Amenity = ResolvedFilters['amenities'][number];
type Vibe = ResolvedFilters['vibes'][number];
type PropertyType = ResolvedFilters['property_types'][number];

const TITLES: Record<Field, string> = {
  place: 'Place',
  dates: 'Dates',
  guests: 'Guests',
  rooms: 'Rooms',
  type: 'Type of stay',
  price: 'Price',
  amenities: 'Amenities',
  vibes: 'Vibes',
  rules: 'House rules',
};

const REMOVE: Record<Field, string> = {
  place: 'Remove place',
  dates: 'Remove dates',
  guests: 'Remove guests',
  rooms: 'Remove rooms',
  type: 'Remove type',
  price: 'Remove price limit',
  amenities: 'Remove amenities',
  vibes: 'Remove vibes',
  rules: 'Remove house rules',
};

const AMENITY_GROUPS: { title: string; items: Amenity[] }[] = [
  {
    title: 'Power and safety',
    items: ['power_24_7', 'generator', 'inverter_solar', 'security', 'gated_estate'],
  },
  {
    title: 'Inside',
    items: [
      'wifi',
      'air_conditioning',
      'kitchen',
      'washing_machine',
      'hot_water',
      'smart_tv',
      'workspace',
      'elevator',
      'ground_floor',
    ],
  },
  {
    title: 'Outside and fun',
    items: ['pool', 'gym', 'parking', 'balcony', 'private_garden', 'snooker_games'],
  },
];

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function amenityLabel(a: Amenity): string {
  return capital(AMENITY_WORDS[a].replace(/^an? /, ''));
}

function toggle<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? items.filter((i) => i !== item) : [...items, item];
}

function Tick({
  label,
  checked,
  onPress,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      aria-checked={checked}
      onPress={onPress}
      style={styles.option}
    >
      <Text style={styles.optionText}>{label}</Text>
      <Icon
        name={checked ? 'check-square' : 'square'}
        size={22}
        tint={checked ? colors.indigo : colors.line}
      />
    </Pressable>
  );
}

function GroupTitle({ children }: { children: string }) {
  return (
    <Text variant="heading" accessibilityRole="header" style={styles.groupTitle}>
      {children}
    </Text>
  );
}

// --- Place ---

function placeMatches(places: Place[], query: string): Place[] {
  const q = query.trim().toLowerCase();
  const pickable = places.filter((p) => p.kind !== 'state');
  if (!q) return pickable;
  return pickable.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 30);
}

function PlaceEditor({
  draft,
  set,
}: {
  draft: ResolvedFilters;
  set: (f: ResolvedFilters) => void;
}) {
  const [query, setQuery] = useState('');
  const places = usePlaces();
  const list = placeMatches(places.data ?? [], query);
  const searching = query.trim().length > 0;
  const cities = searching ? [] : list.filter((p) => p.kind === 'city');
  const areas = list.filter((p) => p.kind !== 'landmark' && (searching || p.kind !== 'city'));
  const landmarks = list.filter((p) => p.kind === 'landmark');
  const tick = (p: Place) => (
    <Tick
      key={p.slug}
      label={p.name}
      checked={draft.place_slugs.includes(p.slug)}
      onPress={() =>
        set({
          ...draft,
          place_slugs: toggle(draft.place_slugs, p.slug).slice(0, 20),
          bounds: null,
        })
      }
    />
  );

  // Full-height sheets don't scroll by themselves, so the list does.
  return (
    <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled">
      <InputField
        label="Search our places"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
      />
      {places.isError ? (
        <Text color="soft">We couldn&apos;t load places. Close this and try again.</Text>
      ) : null}
      {places.isPending ? <PlacesPending paused={places.fetchStatus === 'paused'} /> : null}
      {cities.length > 0 ? <GroupTitle>Cities</GroupTitle> : null}
      {cities.map(tick)}
      {areas.length > 0 ? <GroupTitle>{searching ? 'Places' : 'Popular areas'}</GroupTitle> : null}
      {areas.map(tick)}
      {landmarks.length > 0 ? <GroupTitle>Near a landmark</GroupTitle> : null}
      {landmarks.map((p) => (
        <Tick
          key={p.slug}
          label={p.name}
          checked={draft.near_slug === p.slug}
          onPress={() =>
            set({ ...draft, near_slug: draft.near_slug === p.slug ? null : p.slug, bounds: null })
          }
        />
      ))}
      {list.length === 0 && places.data ? (
        <Text color="soft">We don&apos;t have stays there yet. Try another name.</Text>
      ) : null}
    </ScrollView>
  );
}

/** Before the list of places has loaded. */
export function PlacesPending({ paused }: { paused: boolean }) {
  return paused ? (
    <Text color="soft">You&apos;re offline. Places show here when you&apos;re back.</Text>
  ) : (
    <Loading what="places" height={120} />
  );
}

// --- Dates ---

function nextMonths(today: string, count: number): string[] {
  const months: string[] = [];
  let day = `${today.slice(0, 7)}-01`;
  while (months.length < count) {
    const month = day.slice(0, 7);
    if (!months.includes(month)) months.push(month);
    day = addDays(day, 28);
  }
  return months;
}

function DatesEditor({
  draft,
  set,
  today,
}: {
  draft: ResolvedFilters;
  set: (f: ResolvedFilters) => void;
  today: string;
}) {
  const [mode, setMode] = useState<'exact' | 'flexible'>(draft.window_from ? 'flexible' : 'exact');
  const range: DateRange = {
    checkIn: draft.check_in ?? undefined,
    checkOut: draft.check_out ?? undefined,
  };
  const month = draft.window_from?.slice(0, 7) ?? null;
  const nights = draft.nights ?? 2;

  return (
    <View style={[styles.gap, styles.fill]}>
      <Segmented
        label="Dates"
        options={[
          { value: 'exact', label: 'Exact dates' },
          { value: 'flexible', label: "I'm flexible" },
        ]}
        value={mode}
        onChange={setMode}
      />
      {mode === 'exact' ? (
        <DateRangePicker
          value={range}
          today={today}
          maxNights={90}
          months={12}
          onChange={(r) =>
            set({
              ...draft,
              check_in: r.checkIn ?? null,
              check_out: r.checkOut ?? null,
              window_from: null,
              window_to: null,
              nights: null,
            })
          }
        />
      ) : (
        <ScrollView style={styles.fill}>
          <GroupTitle>Which month?</GroupTitle>
          {nextMonths(today, 6).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="radio"
              accessibilityLabel={formatMonth(Number(m.slice(0, 4)), Number(m.slice(5, 7)))}
              accessibilityState={{ checked: month === m }}
              aria-checked={month === m}
              onPress={() =>
                set({
                  ...draft,
                  check_in: null,
                  check_out: null,
                  ...flexibleWindow(m, today),
                  nights,
                })
              }
              style={styles.option}
            >
              <Text style={styles.optionText}>
                {formatMonth(Number(m.slice(0, 4)), Number(m.slice(5, 7)))}
              </Text>
              {month === m ? <Icon name="check" size={20} tint={colors.indigo} /> : null}
            </Pressable>
          ))}
          <Stepper
            label="Nights"
            value={nights}
            min={1}
            max={30}
            describe={(n) => `${n} ${n === 1 ? 'night' : 'nights'}`}
            onChange={(n) => set({ ...draft, nights: n })}
          />
        </ScrollView>
      )}
    </View>
  );
}

// --- Price ---

function PriceEditor({
  draft,
  set,
}: {
  draft: ResolvedFilters;
  set: (f: ResolvedFilters) => void;
}) {
  const [basis, setBasis] = useState<PriceBasis>(
    draft.total_max_kobo !== null ? 'whole_stay' : 'per_night',
  );
  const [from, setFrom] = useState(koboToNairaText(draft.nightly_min_kobo));
  const [to, setTo] = useState(koboToNairaText(draft.total_max_kobo ?? draft.nightly_max_kobo));
  const hasNights = draft.nights !== null || (draft.check_in !== null && draft.check_out !== null);

  useEffect(() => {
    set(setPrice(draft, basis, nairaToKobo(from), nairaToKobo(to)));
    // Only the guest's typing changes the price; `draft` is read, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basis, from, to]);

  return (
    <View style={styles.gap}>
      <Segmented
        label="Price for"
        options={[
          { value: 'per_night', label: 'Per night' },
          { value: 'whole_stay', label: 'Whole stay' },
        ]}
        value={basis}
        onChange={setBasis}
      />
      <View style={styles.pair}>
        {basis === 'per_night' ? (
          <View style={styles.half}>
            <InputField
              label="From"
              placeholder="Any"
              value={from}
              onChangeText={setFrom}
              keyboardType="number-pad"
            />
          </View>
        ) : null}
        <View style={styles.half}>
          <InputField
            label="Up to"
            placeholder="Any"
            value={to}
            onChangeText={setTo}
            keyboardType="number-pad"
          />
        </View>
      </View>
      {basis === 'whole_stay' && !hasNights ? (
        <Text variant="small" color="soft">
          Add dates or nights too, so we can check your total budget.
        </Text>
      ) : null}
    </View>
  );
}

// --- The sheet ---

type Props = {
  field: Field | null;
  filters: ResolvedFilters;
  onClose: () => void;
  /** Runs the edited filters as a new search, with no text. */
  onApply: (filters: ResolvedFilters, field: Field) => void;
};

export function FilterEditor({ field, filters, onClose, onApply }: Props) {
  const [draft, setDraft] = useState(filters);
  const [today] = useState(() => todayInLagos());
  // The sheet is remounted for each opening (keyed by the field), so the draft starts fresh.
  const open = field !== null;
  const count = useStayCount(draft, open);
  const total = count.data;

  if (!field) return null;
  const set = setDraft;

  let body: ReactNode = null;
  let description: string | undefined;
  switch (field) {
    case 'place':
      body = <PlaceEditor draft={draft} set={set} />;
      break;
    case 'dates':
      body = <DatesEditor draft={draft} set={set} today={today} />;
      break;
    case 'guests':
      body = (
        <Stepper
          label="Guests"
          value={draft.guests ?? 1}
          min={1}
          max={30}
          describe={(n) => `${n} ${n === 1 ? 'guest' : 'guests'}`}
          onChange={(n) => set({ ...draft, guests: n })}
        />
      );
      description = 'Adults and children. Babies don’t count.';
      break;
    case 'rooms':
      body = (
        <View style={styles.gap}>
          <Stepper
            label="Bedrooms"
            value={draft.bedrooms_min ?? 0}
            max={15}
            describe={(n) => (n === 0 ? 'Any' : `${n}+`)}
            onChange={(n) => set({ ...draft, bedrooms_min: n === 0 ? null : n })}
          />
          <Stepper
            label="Beds"
            value={draft.beds_min ?? 0}
            max={40}
            describe={(n) => (n === 0 ? 'Any' : `${n}+`)}
            onChange={(n) => set({ ...draft, beds_min: n === 0 ? null : n })}
          />
          <Stepper
            label="Bathrooms"
            value={draft.bathrooms_min ?? 0}
            max={20}
            describe={(n) => (n === 0 ? 'Any' : `${n}+`)}
            onChange={(n) => set({ ...draft, bathrooms_min: n === 0 ? null : n })}
          />
        </View>
      );
      break;
    case 'type':
      body = (PROPERTY_TYPES as readonly PropertyType[]).map((t) => (
        <Tick
          key={t}
          label={capital(TYPE_WORDS[t])}
          checked={draft.property_types.includes(t)}
          onPress={() => set({ ...draft, property_types: toggle(draft.property_types, t) })}
        />
      ));
      break;
    case 'price':
      body = <PriceEditor draft={draft} set={set} />;
      description =
        'Per night is before fees. Whole stay includes every fee. The full total is shown on every stay.';
      break;
    case 'amenities':
      body = (
        <ScrollView style={styles.fill}>
          {AMENITY_GROUPS.map((group) => (
            <View key={group.title}>
              <GroupTitle>{group.title}</GroupTitle>
              {group.items
                .filter((a) => (AMENITIES as readonly string[]).includes(a))
                .map((a) => (
                  <Tick
                    key={a}
                    label={amenityLabel(a)}
                    checked={draft.amenities.includes(a)}
                    onPress={() => set({ ...draft, amenities: toggle(draft.amenities, a) })}
                  />
                ))}
            </View>
          ))}
        </ScrollView>
      );
      description = 'Stays without these are left out.';
      break;
    case 'vibes':
      body = (VIBES as readonly Vibe[]).map((v) => (
        <Tick
          key={v}
          label={capital(VIBE_WORDS[v])}
          checked={draft.vibes.includes(v)}
          onPress={() => set({ ...draft, vibes: toggle(draft.vibes, v) })}
        />
      ));
      description = 'Vibes only change the order. They never hide a stay.';
      break;
    case 'rules':
      body = (
        <View>
          <Tick
            label="Pets allowed"
            checked={draft.pets}
            onPress={() => set({ ...draft, pets: !draft.pets })}
          />
          <Tick
            label="Celebrations and events allowed"
            checked={draft.events}
            onPress={() => set({ ...draft, events: !draft.events })}
          />
          <Tick
            label="Smoking allowed"
            checked={draft.smoking}
            onPress={() => set({ ...draft, smoking: !draft.smoking })}
          />
        </View>
      );
      break;
  }

  return (
    <EditorSheet
      visible={open}
      onClose={onClose}
      title={TITLES[field]}
      description={description}
      snapPoints={
        field === 'dates' || field === 'place' || field === 'amenities' ? ['full'] : undefined
      }
      primaryLabel={count.isError ? 'Show stays' : showLabel(total)}
      primaryLoading={count.isFetching && total === undefined}
      primaryDisabled={total === 0}
      onPrimary={() => onApply(draft, field)}
      removeLabel={usesField(filters, field) ? REMOVE[field] : undefined}
      onRemove={() => onApply(clearField(filters, field), field)}
    >
      {body}
    </EditorSheet>
  );
}

/** "Add" and "Change search": a list of parts that opens the chosen editor. */
export function PartPicker({
  visible,
  title,
  fields,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  fields: Field[];
  onPick: (field: Field) => void;
  onClose: () => void;
}) {
  const ordered = useMemo(() => FIELD_ORDER.filter((f) => fields.includes(f)), [fields]);
  return (
    <EditorSheet
      visible={visible}
      onClose={onClose}
      title={title}
      primaryLabel="Close"
      onPrimary={onClose}
    >
      {ordered.map((f) => (
        <Pressable
          key={f}
          accessibilityRole="button"
          accessibilityLabel={FIELD_LABELS[f]}
          accessibilityHint="Opens this part"
          onPress={() => onPick(f)}
          style={styles.option}
        >
          <Text style={styles.optionText}>{TITLES[f]}</Text>
          <Icon name="chevron-right" size={20} tint={colors.soft} />
        </Pressable>
      ))}
    </EditorSheet>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space.l },
  fill: { flex: 1 },
  pair: { flexDirection: 'row', gap: space.m },
  half: { flex: 1 },
  groupTitle: { marginTop: space.l, marginBottom: space.xs },
  option: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
    borderBottomWidth: hairline,
    borderBottomColor: colors.pale,
  },
  optionText: { flex: 1 },
});
