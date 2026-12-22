import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, markerDurationMs, radius, space, textStyles } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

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
  /** Lists every part, for anyone who finds the words hard to hit. */
  onOpenAll?: () => void;
  /** The part that just changed redraws its marker once. */
  changedKey?: string;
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
  part?: { key: string; label: string; fullText: string; first: boolean };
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
              }
            : undefined,
      });
    });
  });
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

function Marker({ animate }: { animate: boolean }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(1);

  useEffect(() => {
    if (!animate || reduceMotion) return;
    progress.set(0);
    progress.set(withTiming(1, { duration: markerDurationMs }));
  }, [animate, reduceMotion, progress]);

  const style = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));
  return <Animated.View pointerEvents="none" style={[styles.marker, style]} />;
}

/** The search as a sentence. Every yellow part can be tapped to change it. */
export function SentenceBar({
  pieces,
  onPressPart,
  onPressBackground,
  onAdd,
  onOpenAll,
  changedKey,
  compact = false,
  oneLine = false,
}: Props) {
  const words = toWords(pieces);
  const textStyle = compact ? textStyles.sentenceSmall : textStyles.sentence;
  const variant = compact ? 'sentenceSmall' : 'sentence';
  const slop = Math.max(0, Math.ceil((48 - textStyle.lineHeight) / 2));

  return (
    <Pressable
      accessible={false}
      onPress={onPressBackground}
      disabled={!onPressBackground}
      style={[styles.bar, compact && styles.compactBar]}
    >
      <View
        style={[styles.words, oneLine && { maxHeight: textStyle.lineHeight, overflow: 'hidden' }]}
      >
        {words.map((word) => {
          const label = word.text + (word.markedSpace ? ' ' : '');
          const content = (
            <View style={styles.word}>
              {word.part ? <Marker animate={word.part.key === changedKey} /> : null}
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
                accessibilityRole="button"
                accessibilityLabel={`${partLabel}, ${fullText.replace(/\u00A0/g, ' ')}`}
                accessibilityHint="Double tap to change."
                accessibilityElementsHidden={!first}
                importantForAccessibility={first ? 'yes' : 'no-hide-descendants'}
              >
                {content}
              </Pressable>
              {trailing}
            </View>
          );
        })}
      </View>

      {onAdd || onOpenAll ? (
        <View style={styles.actions}>
          {onAdd ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add to your search"
              onPress={onAdd}
              style={styles.action}
            >
              <Icon name="plus" size={18} color="mid" />
              <Text variant="smallStrong" color="mid">
                Add
              </Text>
            </Pressable>
          ) : null}
          {onOpenAll ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change search"
              onPress={onOpenAll}
              style={styles.action}
            >
              <Icon name="sliders" size={18} color="mid" />
              <Text variant="smallStrong" color="mid">
                Change search
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.l },
  action: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
});
