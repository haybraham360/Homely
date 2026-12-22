import Feather from '@react-native-vector-icons/feather';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { colors } from '@/theme';

export type IconName = ComponentProps<typeof Feather>['name'];
type ColorToken = keyof typeof colors;

type Props = {
  name: IconName;
  size?: number;
  color?: ColorToken;
  /** A colour given by a parent, such as the tab bar. Overrides `color`. */
  tint?: ColorValue;
};

/** Decorative line icon. The control around it carries the words for screen readers. */
export function Icon({ name, size = 22, color = 'ink', tint }: Props) {
  return (
    <Feather
      name={name}
      size={size}
      color={tint ?? colors[color]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}
