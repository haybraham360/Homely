import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, minTouch, radius, space, textStyles } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';
import { useAnnounce } from './use-announce';

/** What a ref to a Field points at, for moving focus to it. */
export type FieldHandle = ComponentRef<typeof TextInput>;

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  label: string;
  hint?: string;
  error?: string;
  ref?: Ref<FieldHandle>;
};

/** A labelled text box. Errors are shown in words with an icon, under the box. */
export function Field({ label, hint, error, onFocus, onBlur, ref, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  useAnnounce(error);

  return (
    <View style={styles.wrap}>
      <Text variant="heading" accessibilityElementsHidden importantForAccessibility="no">
        {label}
      </Text>
      {hint ? (
        <Text variant="small" color="soft">
          {hint}
        </Text>
      ) : null}
      <TextInput
        {...input}
        ref={ref}
        accessibilityLabel={error ? `${label}, ${error}` : label}
        accessibilityHint={hint}
        placeholderTextColor={colors.soft}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[styles.input, focused && styles.focused, error ? styles.invalid : null]}
      />
      {error ? (
        <View style={styles.error}>
          <Icon name="alert-circle" size={16} color="error" />
          <Text variant="small" color="error" style={styles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.s },
  input: {
    ...textStyles.body,
    color: colors.ink,
    minHeight: minTouch,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: radius.input,
    paddingHorizontal: space.m,
    paddingVertical: space.m,
  },
  focused: { borderColor: colors.indigo, borderWidth: 2 },
  invalid: { borderColor: colors.error, borderWidth: 2 },
  error: { flexDirection: 'row', gap: space.xs, alignItems: 'center' },
  errorText: { flex: 1 },
});
