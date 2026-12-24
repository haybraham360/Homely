import { StyleSheet, View } from 'react-native';

import { colors, radius, space } from '@/theme';

import { Button } from './button';
import { Icon, type IconName } from './icon';
import { Text } from './text';
import { useAnnounce } from './use-announce';

export type NoticeTone = 'info' | 'warning' | 'error';

type Props = {
  tone?: NoticeTone;
  title?: string;
  /** One message, or several lines (one Notice holds every note for a search). */
  messages: string | string[];
  action?: { label: string; onPress: () => void };
  /** For a number or address the person may need to copy. */
  selectable?: boolean;
};

const toneLook: Record<NoticeTone, { icon: IconName; background: string; border: string }> = {
  info: { icon: 'info', background: colors.pale, border: colors.pale },
  warning: { icon: 'alert-triangle', background: colors.mist, border: colors.line },
  error: { icon: 'alert-circle', background: colors.white, border: colors.error },
};

/** Says what happened and what to do next. Tone is shown with an icon and words, never colour alone. */
export function Notice({ tone = 'info', title, messages, action, selectable }: Props) {
  const lines = Array.isArray(messages) ? messages : [messages];
  const look = toneLook[tone];
  useAnnounce(tone === 'error' ? [title, ...lines].filter(Boolean).join('. ') : undefined);
  return (
    <View style={[styles.box, { backgroundColor: look.background, borderColor: look.border }]}>
      <View style={styles.row} accessible accessibilityRole={tone === 'error' ? 'alert' : 'text'}>
        <Icon name={look.icon} size={20} color={tone === 'error' ? 'error' : 'indigo'} />
        <View style={styles.body}>
          {title ? (
            <Text variant="heading" color={tone === 'error' ? 'error' : 'ink'}>
              {title}
            </Text>
          ) : null}
          {lines.map((line, i) => (
            <Text key={i} variant="small" selectable={selectable}>
              {line}
            </Text>
          ))}
        </View>
      </View>
      {action ? (
        <View style={styles.action}>
          <Button label={action.label} onPress={action.onPress} variant="quiet" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.button, borderWidth: 1.5, padding: space.m, gap: space.m },
  row: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
  body: { flex: 1, gap: space.xs },
  action: { paddingLeft: 20 + space.m },
});
