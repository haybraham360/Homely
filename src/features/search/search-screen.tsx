// Search (docs/07): one box, the keyboard up, examples that run when tapped, recent searches.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';

import { colors, hairline, minTouch, space } from '@/theme';
import { Button } from '@/ui/button';
import { IconButton } from '@/ui/icon-button';
import { RequestBox } from '@/ui/request-box';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { handOff } from './handoff';
import { addRecent, clearRecent, readRecent } from './recent';

export const EXAMPLES = [
  'Family house in Ikeja GRA for Easter, we have a dog',
  'Abeg, Yaba, constant light, no pass 50k',
  'Somewhere romantic near water in Abuja',
];

const MAX_TEXT = 300;

/** Opens Results for typed text. Saves it to recent searches first. */
export function runSearch(text: string) {
  const clean = text.trim();
  if (!clean) return;
  void addRecent(clean);
  router.push({ pathname: '/results', params: { s: handOff(clean) } });
}

function Suggestion({ text, hint }: { text: string; hint: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={hint}
      onPress={() => runSearch(text)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text>{text}</Text>
    </Pressable>
  );
}

export function SearchScreen() {
  // A link may fill the box, but only the person pressing Search runs it.
  const params = useLocalSearchParams<{ text?: string }>();
  const [text, setText] = useState(() => (params.text ?? '').slice(0, MAX_TEXT));
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void readRecent().then((items) => {
      if (live) setRecent(items);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <Screen
        header={<IconButton icon="chevron-left" label="Back" onPress={() => router.back()} />}
      >
        <Text variant="question" accessibilityRole="header">
          Where do you want to stay?
        </Text>
        <View style={styles.box}>
          <RequestBox
            value={text}
            onChangeText={setText}
            onSubmit={() => runSearch(text)}
            label="Where do you want to stay?"
            autoFocus
            maxLength={MAX_TEXT}
          />
          <Text variant="small" color="soft">
            Type it the way you&apos;d say it. English or Pidgin is fine.
          </Text>
        </View>

        {recent.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text variant="heading" accessibilityRole="header">
                Recent searches
              </Text>
              <Button
                label="Clear recent searches"
                variant="quiet"
                hint="Removes recent searches from this phone"
                onPress={() => {
                  void clearRecent();
                  setRecent([]);
                }}
              />
            </View>
            {recent.map((item) => (
              <Suggestion key={item} text={item} hint="Searches again" />
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          {recent.length > 0 ? (
            <Text variant="heading" accessibilityRole="header">
              Try one of these
            </Text>
          ) : null}
          {EXAMPLES.map((item) => (
            <Suggestion key={item} text={item} hint="Runs this search" />
          ))}
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.white },
  box: { gap: space.s, marginTop: space.xl },
  section: { marginTop: space.xxl },
  sectionHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  row: {
    minHeight: minTouch,
    justifyContent: 'center',
    paddingVertical: space.m,
    borderTopWidth: hairline,
    borderTopColor: colors.pale,
  },
  pressed: { backgroundColor: colors.mist },
});
