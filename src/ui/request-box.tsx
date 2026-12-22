import type { ComponentRef, Ref } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';

import { colors, minTouch, radius, space, textStyles } from '@/theme';

import { IconButton } from './icon-button';

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  /** Name read by screen readers, such as "Where do you want to stay?". */
  label: string;
  submitLabel?: string;
  busy?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

const MAX_LINES = 5;

/** The big box where people type a request. Grows to five lines, then scrolls. */
export function RequestBox({
  value,
  onChangeText,
  onSubmit,
  placeholder,
  label,
  submitLabel = 'Search',
  busy = false,
  autoFocus,
  maxLength = 500,
  ref,
}: Props) {
  const empty = value.trim().length === 0;
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.box}>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.soft}
        accessibilityLabel={label}
        multiline
        maxLength={maxLength}
        autoFocus={autoFocus}
        autoCorrect
        submitBehavior="submit"
        returnKeyType="search"
        onSubmitEditing={() => {
          if (!empty && !busy) onSubmit();
        }}
        // Five lines at any text size, then it scrolls.
        style={[styles.input, { maxHeight: LINE * fontScale * MAX_LINES + space.l }]}
      />
      {busy ? (
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={submitLabel}
          accessibilityState={{ disabled: true, busy: true }}
          style={styles.busy}
        >
          <ActivityIndicator color={colors.indigo} />
        </View>
      ) : (
        <IconButton
          icon="arrow-up"
          label={submitLabel}
          onPress={onSubmit}
          disabled={empty}
          variant="solid"
          size={40}
        />
      )}
    </View>
  );
}

const LINE = textStyles.sentence.lineHeight;

const styles = StyleSheet.create({
  busy: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  box: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderWidth: 2,
    borderColor: colors.indigo,
    borderRadius: radius.requestBox,
    paddingLeft: space.l,
    paddingRight: 0,
    paddingVertical: 0,
    minHeight: minTouch + space.l,
  },
  input: {
    ...textStyles.sentence,
    color: colors.ink,
    flex: 1,
    paddingVertical: space.s,
    textAlignVertical: 'top',
  },
});
