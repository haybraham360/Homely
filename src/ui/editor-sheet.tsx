import { BottomSheet, RNHostView, type SnapPoint } from '@expo/ui';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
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
          <View style={styles.header}>
            <Text variant="title" accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <IconButton icon="x" label="Close" onPress={onClose} />
          </View>
          {description ? (
            <Text variant="small" color="soft">
              {description}
            </Text>
          ) : null}
          <View style={snapPoints ? styles.fill : null}>{children}</View>
          <View style={styles.footer}>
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
  footer: { gap: space.s },
});
