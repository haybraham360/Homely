import { StyleSheet, View } from 'react-native';

import { colors, radius, space } from '@/theme';

import { Button } from './button';
import { Icon } from './icon';
import { Text } from './text';

export type MessageStatus = 'sending' | 'waiting' | 'retrying' | 'sent' | 'failed';

type Props = {
  text: string;
  mine: boolean;
  /** The other person's first name, read aloud for their messages. */
  senderName?: string;
  /** Already formatted, such as "14:05". */
  time: string;
  status?: MessageStatus;
  onRetry?: () => void;
};

/** One chat message. A failed message stays on screen with "Try again". */
export function MessageBubble({ text, mine, senderName, time, status = 'sent', onRetry }: Props) {
  const statusWords = {
    sending: 'Sending',
    waiting: "Sends when you're back online",
    retrying: "Not sent yet. We'll keep trying.",
    failed: 'Not sent',
    sent: time,
  }[status];

  return (
    <View style={[styles.wrap, mine ? styles.mineWrap : styles.theirsWrap]}>
      <View
        accessible
        accessibilityLabel={`${mine ? 'You' : (senderName ?? 'They')} said: ${text}${/[.!?…]$/.test(text) ? '' : '.'} ${statusWords}`}
        style={[styles.bubble, mine ? styles.mine : styles.theirs]}
      >
        <Text color={mine ? 'white' : 'ink'} selectable>
          {text}
        </Text>
      </View>
      <View style={styles.meta}>
        {status === 'failed' ? <Icon name="alert-circle" size={14} color="error" /> : null}
        <Text
          variant="small"
          color={status === 'failed' ? 'error' : 'soft'}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {statusWords}
        </Text>
      </View>
      {status === 'failed' && onRetry ? (
        <Button label="Try again" onPress={onRetry} variant="quiet" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { maxWidth: '82%', gap: space.xs, marginVertical: space.xs },
  mineWrap: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  theirsWrap: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  bubble: { borderRadius: radius.sheet - 4, paddingHorizontal: space.l, paddingVertical: space.m },
  mine: { backgroundColor: colors.indigo, borderBottomRightRadius: space.xs },
  theirs: { backgroundColor: colors.mist, borderBottomLeftRadius: space.xs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
