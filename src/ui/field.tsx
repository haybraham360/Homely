import { useId, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, minTouch, radius, space, textStyles } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  label: string;
  hint?: string;
  error?: string;
};

/** A labelled text box. Errors are shown in words with an icon, under the box. */
export function Field({ label, hint, error, onFocus, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  const id = useId();
  const described = [hint, error].filter(Boolean).join('. ');

  return (
    <View style={styles.wrap}>
      <Text variant="heading" nativeID={`${id}-label`}>
        {label}
      </Text>
      {hint ? (
        <Text variant="small" color="soft">
          {hint}
        </Text>
      ) : null}
      <TextInput
        {...input}
        accessibilityLabel={label}
        accessibilityLabelledBy={`${id}-label`}
        accessibilityHint={described || undefined}
        aria-invalid={Boolean(error)}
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
