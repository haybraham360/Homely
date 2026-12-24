import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { colors, markerDurationMs, radius, space, textStyles } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

const WEB = Platform.OS === 'web';

export type SentencePiece =
  | { kind: 'text'; text: string }
  /** A part the guest can change. `label` names it for screen readers, such as "Price". */
  | { kind: 'part'; key: string; text: string; label: string };

type Props = {
  pieces: SentencePiece[];
  onPressPart: (key: string) => void;
  /** Tapping the space around the parts, to type a change. */
  onPressBackground?: () => void;
  /** Opens the parts not in use yet. */
  onAdd?: () => void;
  /** Lists every part. Required: some parts are small to hit, and this is the way round that. */
  onOpenAll: () => void;
  /** The part that just changed redraws its marker once. Raise `id` on every change. */
  changed?: { key: string; id: number };
  /** Smaller text, used over the map. */
  compact?: boolean;
  /** Shrinks to one line while the list scrolls. */
  oneLine?: boolean;
};

type Word = {
  id: string;
  text: string;
  /** Space after the word, drawn outside the marker. */
  spaceAfter: boolean;
  /** Space after the word, drawn inside the marker because the part continues. */
  markedSpace: boolean;
  part?: {
    key: string;
    label: string;
    fullText: string;
    first: boolean;
    index: number;
    count: number;
  };
};

// Regular spaces split words. A no-break space (\u00A0) keeps words together.
function toWords(pieces: SentencePiece[]): Word[] {
  const words: Word[] = [];
  pieces.forEach((piece, p) => {
    const tokens = piece.text.split(/( +)/);
    tokens.forEach((token, t) => {
      if (token === '') return;
      if (/^ +$/.test(token)) {
        const last = words.at(-1);
        if (last) last.spaceAfter = true;
        return;
      }
      words.push({
        id: `${p}-${t}`,
        text: token,
        spaceAfter: false,
        markedSpace: false,
        part:
          piece.kind === 'part'
            ? {
                key: piece.key,
                label: piece.label,
                fullText: piece.text.trim(),
                first: !words.some((w) => w.part?.key === piece.key),
                index: words.filter((w) => w.part?.key === piece.key).length,
                count: 0,
              }
            : undefined,
      });
    });
  });
  for (const word of words) {
    if (word.part) word.part.count = words.filter((w) => w.part?.key === word.part?.key).length;
  }
  // Inside a part, the space between two words is marked too, so the band looks continuous.
  words.forEach((word, i) => {
    const next = words[i + 1];
    if (word.part && word.spaceAfter && next?.part?.key === word.part.key) {
      word.spaceAfter = false;
      word.markedSpace = true;
    }
  });
  return words;
}

/** Each word of a part draws its share of the 250 ms in turn, so the band runs left to right. */
function Marker({ changeId, index, count }: { changeId?: number; index: number; count: number }) {
  const reduceMotion = useReducedMotion();
  // A part that arrives already changed starts empty, so it never flashes full.
  const progress = useSharedValue(changeId !== undefined && !reduceMotion ? 0 : 1);

  useEffect(() => {
    if (changeId === undefined || reduceMotion) return;
    const share = markerDurationMs / Math.max(1, count);
    progress.set(0);
    progress.set(withDelay(share * index, withTiming(1, { duration: share })));
  }, [changeId, index, count, reduceMotion, progress]);

  const style = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));
  return <Animated.View pointerEvents="none" style={[styles.marker, style]} />;
}

function Action({
  icon,
  label,
  spoken,
  onPress,
}: {
  icon: IconName;
  label: string;
  spoken?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      onPress={onPress}
      style={styles.action}
    >
      <Icon name={icon} size={18} color="mid" />
      <Text variant="smallStrong" color="mid">
        {label}
      </Text>
    </Pressable>
  );
}

/** The search as a sentence. Every yellow part can be tapped to change it. */
export function SentenceBar({
  pieces,
  onPressPart,
  onPressBackground,
  onAdd,
  onOpenAll,
  changed,
  compact = false,
  oneLine = false,
}: Props) {
  const words = toWords(pieces);
  const textStyle = compact ? textStyles.sentenceSmall : textStyles.sentence;
  const variant = compact ? 'sentenceSmall' : 'sentence';
  const { fontScale } = useWindowDimensions();
  const slop = Math.max(0, Math.ceil((48 - textStyle.lineHeight * fontScale) / 2));

  return (
    <Pressable
      accessible={false}
      tabIndex={WEB ? -1 : undefined}
      onPress={onPressBackground}
      disabled={!onPressBackground}
      style={[styles.bar, compact && styles.compactBar]}
    >
      <View
        style={[
          styles.words,
          oneLine && { maxHeight: Math.ceil(textStyle.lineHeight * fontScale), overflow: 'hidden' },
        ]}
      >
        {words.map((word) => {
          const label = word.text + (word.markedSpace ? ' ' : '');
          const content = (
            <View style={styles.word}>
              {word.part ? (
                <Marker
                  changeId={word.part.key === changed?.key ? changed.id : undefined}
                  index={word.part.index}
                  count={word.part.count}
                />
              ) : null}
              <Text variant={variant}>{label}</Text>
            </View>
          );
          const trailing = word.spaceAfter ? <Text variant={variant}> </Text> : null;

          if (!word.part) {
            return (
              <View
                key={word.id}
                style={styles.inline}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                {content}
                {trailing}
              </View>
            );
          }

          const { key, label: partLabel, fullText, first } = word.part;
          return (
            <View key={word.id} style={styles.inline}>
              <Pressable
                onPress={() => onPressPart(key)}
                hitSlop={{ top: slop, bottom: slop }}
                accessible={first}
                // One stop for the Tab key per part, not one per word.
                {...(WEB && !first ? { tabIndex: -1 as const, 'aria-hidden': true } : null)}
                accessibilityRole="button"
                accessibilityLabel={`${partLabel}, ${fullText.replace(/\u00A0/g, ' ')}`}
                // TalkBack adds its own "double-tap to activate", so the hint is for iOS.
                accessibilityHint={Platform.OS === 'ios' ? 'Double tap to change.' : undefined}
                accessibilityElementsHidden={!first}
                importantForAccessibility={first ? 'yes' : 'no-hide-descendants'}
                accessibilityActions={
                  oneLine
                    ? [{ name: 'activate' }, { name: 'changeSearch', label: 'Change search' }]
                    : undefined
                }
                onAccessibilityAction={(e) => {
                  if (e.nativeEvent.actionName === 'changeSearch') onOpenAll();
                  else onPressPart(key);
                }}
              >
                {content}
              </Pressable>
              {trailing}
            </View>
          );
        })}
      </View>

      {/* Shrunk to one line, the bar shows words only; screen readers reach
          "Change search" as an action on each part. Over the map, only that one shows. */}
      {oneLine ? null : (
        <View style={styles.actions}>
          {onAdd && !compact ? (
            <Action icon="plus" label="Add" spoken="Add to your search" onPress={onAdd} />
          ) : null}
          {onPressBackground && !compact ? (
            <Action icon="edit-3" label="Type a change" onPress={onPressBackground} />
          ) : null}
          <Action icon="sliders" label="Change search" onPress={onOpenAll} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.white,
    borderRadius: radius.sentenceBar,
    paddingVertical: space.s,
    gap: space.xs,
  },
  compactBar: { paddingVertical: space.xs },
  words: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  inline: { flexDirection: 'row', alignItems: 'flex-end' },
  word: { position: 'relative' },
  // A flat band behind the lower part of the words.
  marker: {
    position: 'absolute',
    left: 0,
    bottom: '12%',
    height: '38%',
    backgroundColor: colors.danfo,
  },
  // Each action is already 48 tall, so a second row needs no gap above it.
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l },
  action: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
});
