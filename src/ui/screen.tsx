import type { ComponentRef, ReactNode, Ref } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, screenMargin, space } from '@/theme';

import { Text } from './text';

type Props = {
  title?: string;
  children: ReactNode;
  /** Off when the screen has its own list. */
  scroll?: boolean;
  /** Shown above the title, such as a back button. */
  header?: ReactNode;
  /** To move the page, such as to something that just opened below. */
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
};

/** White page with the screen margin and safe areas. */
export function Screen({ title, children, scroll = true, header, scrollRef }: Props) {
  const body = (
    <>
      {header ? <View style={styles.header}>{header}</View> : null}
      {title ? (
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {children}
    </>
  );
  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {body}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill]}>{body}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.white },
  content: { paddingHorizontal: screenMargin, paddingVertical: space.l, gap: space.l },
  fill: { flex: 1 },
  // A lone Back button keeps to the left instead of stretching across the page.
  header: { flexDirection: 'row' },
});
