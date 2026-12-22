import { BottomSheet, RNHostView, type SnapPoint } from '@expo/ui';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, screenMargin, space } from '@/theme';

import { Button } from './button';
import { IconButton } from './icon-button';
import { Text } from './text';

type Props = {
  visible: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Says how many stays will show: "Show 3 stays". */
  primaryLabel: string;
  onPrimary: () => void;
  primaryLoading?: boolean;
  primaryDisabled?: boolean;
  /** Such as "Remove price limit". */
  removeLabel?: string;
  onRemove?: () => void;
  /** Leave out to fit the content. Use ['full'] for the calendar. */
  snapPoints?: SnapPoint[];
};

/** A sheet for changing one part of the search. Uses the phone's own sheet. */
export function EditorSheet({
  visible,
  onClose,
  title,
  description,
  children,
  primaryLabel,
  onPrimary,
  primaryLoading,
  primaryDisabled,
  removeLabel,
  onRemove,
  snapPoints,
}: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // Fitted sheets scroll their middle, so the buttons stay reachable at large text
  // and with the keyboard up. Full-height sheets hold a list that scrolls itself.
  // The title and buttons are measured, since both grow with the text size.
  const [headerHeight, setHeaderHeight] = useState(64);
  const [footerHeight, setFooterHeight] = useState(140);
  const chrome = headerHeight + footerHeight + space.l * 3 + insets.bottom + space.l;
  const maxMiddle = Math.max(120, height * 0.9 - insets.top - chrome);
  return (
    <BottomSheet
      isPresented={visible}
      onDismiss={onClose}
      snapPoints={snapPoints}
      contentPadding={0}
      containerColor={colors.white}
    >
      <RNHostView matchContents={snapPoints ? false : { vertical: true }}>
        <View
          style={[
            styles.sheet,
            snapPoints && styles.fill,
            { paddingBottom: insets.bottom + space.l },
          ]}
          accessibilityViewIsModal
        >
          <View
            style={styles.header}
            onLayout={(e) => setHeaderHeight(Math.ceil(e.nativeEvent.layout.height))}
          >
            <Text variant="title" accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <IconButton icon="x" label="Close" onPress={onClose} />
          </View>
          {snapPoints ? (
            <>
              {description ? (
                <Text variant="small" color="soft">
                  {description}
                </Text>
              ) : null}
              <View style={styles.fill}>{children}</View>
            </>
          ) : (
            <ScrollView
              style={{ maxHeight: maxMiddle }}
              contentContainerStyle={styles.middle}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              {description ? (
                <Text variant="small" color="soft">
                  {description}
                </Text>
              ) : null}
              {children}
            </ScrollView>
          )}
          <View
            style={styles.footer}
            onLayout={(e) => setFooterHeight(Math.ceil(e.nativeEvent.layout.height))}
          >
            <Button
              label={primaryLabel}
              onPress={onPrimary}
              loading={primaryLoading}
              disabled={primaryDisabled}
              fullWidth
            />
            {removeLabel && onRemove ? (
              <Button label={removeLabel} onPress={onRemove} variant="quiet" fullWidth />
            ) : null}
          </View>
        </View>
      </RNHostView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.white,
    paddingHorizontal: screenMargin,
    paddingTop: space.l,
    gap: space.l,
  },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1 },
  middle: { gap: space.l },
  footer: { gap: space.s },
});
