import { memo, useCallback, useMemo, type ReactElement } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { WEEKDAYS_SHORT, formatDayLong, formatMonth, monthGrid, type IsoDate } from '@/lib/dates';
import { colors, radius, space } from '@/theme';

import { dayState, pickDate, type DateRange, type PickContext } from './date-range';
import { Text } from './text';

type Props = {
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** Today in Lagos, from todayInLagos(). */
  today: IsoDate;
  /** Nights that can't be booked. */
  unavailable?: ReadonlySet<IsoDate>;
  maxNights?: number;
  minNights?: number;
  /** Nights shown apart from the rest that can still be chosen: a host's blocked ones. */
  marked?: ReadonlySet<IsoDate>;
  /** What screen readers call each kind of day. Guest words when left out. */
  words?: DayWords;
  /** Scrolls away above the months. */
  header?: ReactElement;
  /** How many months to show from today's month. */
  months?: number;
};

type DayWords = {
  start: string;
  end: string;
  inRange: string;
  unavailable: string;
  marked: string;
};
const GUEST_WORDS: DayWords = {
  start: 'check-in',
  end: 'check-out',
  inRange: 'in your stay',
  unavailable: 'taken',
  marked: 'blocked',
};

const NO_NIGHTS: ReadonlySet<IsoDate> = new Set();

type Month = { year: number; month: number };

function monthsFrom(today: IsoDate, count: number): Month[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return Array.from({ length: count }, (_, i) => {
    const m = month - 1 + i;
    return { year: year + Math.floor(m / 12), month: (m % 12) + 1 };
  });
}

const Day = memo(function Day({
  date,
  range,
  ctx,
  marked,
  words: say,
  onPick,
}: {
  date: IsoDate;
  range: DateRange;
  ctx: PickContext;
  marked: boolean;
  words: DayWords;
  onPick: (date: IsoDate) => void;
}) {
  const state = dayState(date, range, ctx);
  const chosen = state.start || state.end;
  const words = [
    formatDayLong(date),
    state.start ? say.start : null,
    state.end ? say.end : null,
    state.inRange ? say.inRange : null,
    state.today ? 'today' : null,
    // A taken night can still be the check-out day.
    state.unavailable && state.disabled ? say.unavailable : null,
    marked ? say.marked : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={words}
      accessibilityState={{ disabled: state.disabled, selected: chosen }}
      disabled={state.disabled}
      onPress={() => onPick(date)}
      style={[
        styles.cell,
        (state.inRange || (state.start && range.checkOut) || state.end) && styles.band,
        state.start && range.checkOut && styles.bandStart,
        state.end && styles.bandEnd,
      ]}
    >
      <View style={[styles.circle, marked && styles.marked, chosen && styles.chosen]}>
        <Text
          variant={state.today ? 'smallStrong' : 'small'}
          tabular
          color={
            chosen
              ? 'white'
              : state.disabled
                ? state.unavailable && !state.past
                  ? 'soft'
                  : 'line'
                : 'ink'
          }
          maxFontSizeMultiplier={1.4}
          style={
            state.disabled && state.unavailable ? styles.struck : state.today ? styles.today : null
          }
        >
          {Number(date.slice(8))}
        </Text>
      </View>
    </Pressable>
  );
});

/** Pick check-in, then check-out. Past days and taken nights can't be chosen. */
export function DateRangePicker({
  value,
  onChange,
  today,
  unavailable = NO_NIGHTS,
  maxNights = 90,
  minNights = 1,
  months = 12,
  marked = NO_NIGHTS,
  words = GUEST_WORDS,
  header,
}: Props) {
  const ctx = useMemo<PickContext>(
    () => ({ today, unavailable, maxNights, minNights }),
    [today, unavailable, maxNights, minNights],
  );
  const list = useMemo(() => monthsFrom(today, months), [today, months]);
  const onPick = useCallback(
    (date: IsoDate) => {
      const next = pickDate(value, date, ctx);
      if (next !== value) onChange(next);
    },
    [value, ctx, onChange],
  );

  return (
    <View style={styles.wrap}>
      <View
        style={styles.week}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {WEEKDAYS_SHORT.map((d) => (
          <Text
            key={d}
            variant="small"
            color="soft"
            align="center"
            maxFontSizeMultiplier={1.4}
            numberOfLines={1}
            style={styles.weekday}
          >
            {d}
          </Text>
        ))}
      </View>
      <FlatList
        data={list}
        ListHeaderComponent={header}
        keyExtractor={(m) => `${m.year}-${m.month}`}
        extraData={[value, ctx, marked]}
        initialNumToRender={2}
        windowSize={3}
        renderItem={({ item }) => (
          <View style={styles.month}>
            <Text variant="heading" accessibilityRole="header">
              {formatMonth(item.year, item.month)}
            </Text>
            {monthGrid(item.year, item.month).map((week, w) => (
              <View key={w} style={styles.week}>
                {week.map((date, d) =>
                  date ? (
                    <Day
                      key={date}
                      date={date}
                      range={value}
                      ctx={ctx}
                      marked={marked.has(date)}
                      words={words}
                      onPick={onPick}
                    />
                  ) : (
                    <View key={`blank-${d}`} style={styles.cell} />
                  ),
                )}
              </View>
            ))}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Reaches into the sheet's margin so each day is at least 48 wide on small phones.
  wrap: { flex: 1, gap: space.s, marginHorizontal: -space.m },
  week: { flexDirection: 'row' },
  weekday: { flex: 1 },
  month: { gap: space.s, paddingVertical: space.m },
  cell: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  band: { backgroundColor: colors.pale },
  bandStart: { borderTopLeftRadius: radius.round, borderBottomLeftRadius: radius.round },
  bandEnd: { borderTopRightRadius: radius.round, borderBottomRightRadius: radius.round },
  circle: {
    minWidth: 40,
    minHeight: 40,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marked: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.mid },
  chosen: { backgroundColor: colors.indigo, borderWidth: 0 },
  struck: { textDecorationLine: 'line-through' },
  today: { textDecorationLine: 'underline' },
});
