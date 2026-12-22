import { StyleSheet, View } from 'react-native';

import { space } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

type Props = {
  icon: IconName;
  title: string;
  detail?: string;
};

/** One line in "What you'll have". */
export function FeatureRow({ icon, title, detail }: Props) {
  return (
    <View accessible accessibilityLabel={detail ? `${title}. ${detail}` : title} style={styles.row}>
      <Icon name={icon} size={24} color="indigo" />
      <View style={styles.text}>
        <Text variant="heading">{title}</Text>
        {detail ? (
          <Text variant="small" color="soft">
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.l, alignItems: 'flex-start', paddingVertical: space.m },
  text: { flex: 1, gap: 2 },
});
