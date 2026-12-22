import { StyleSheet, View } from 'react-native';

import { space } from '@/theme';

import { Button } from './button';
import { Icon, type IconName } from './icon';
import { Text } from './text';

type Props = {
  icon?: IconName;
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
};

/** For nothing-here-yet, errors with a retry, and offline. Always says what to do next. */
export function EmptyState({ icon, title, message, action }: Props) {
  return (
    <View style={styles.box}>
      {icon ? <Icon name={icon} size={32} color="mid" /> : null}
      <Text variant="heading" accessibilityRole="header">
        {title}
      </Text>
      {message ? (
        <Text variant="body" color="soft">
          {message}
        </Text>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.m, paddingVertical: space.xxl, alignItems: 'flex-start' },
});
