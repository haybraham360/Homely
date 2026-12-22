import type { ComponentRef, Ref } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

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
        numberOfLines={MAX_LINES}
        maxLength={maxLength}
        autoFocus={autoFocus}
        autoCorrect
        submitBehavior="submit"
        returnKeyType="search"
        onSubmitEditing={() => {
          if (!empty && !busy) onSubmit();
        }}
        style={styles.input}
      />
      <IconButton
        icon="arrow-up"
        label={submitLabel}
        onPress={onSubmit}
        disabled={empty || busy}
        variant="solid"
        size={40}
      />
    </View>
  );
}

const LINE = textStyles.sentence.lineHeight;

const styles = StyleSheet.create({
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
    maxHeight: LINE * MAX_LINES + space.l,
    paddingVertical: space.s,
    textAlignVertical: 'top',
  },
});
