// Messages (docs/07): person, stay, last message, time and unread, newest first.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { colors, hairline, radius, space } from '@/theme';
import { Avatar } from '@/ui/avatar';
import { EmptyState } from '@/ui/empty-state';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';

import { useConversations } from './hooks';
import { nameOf, whenShort, type Conversation } from './present';

const OFFLINE = (
  <EmptyState
    icon="wifi-off"
    title="No connection"
    message="You're offline. We'll load this when you're back."
  />
);

export function MessagesScreen() {
  const { ready, session, keptUserId } = useSession();
  return (
    <Screen title="Messages" scroll={false}>
      {!ready ? (
        <Loading />
      ) : session ? (
        <List userId={session.user.id} />
      ) : keptUserId ? (
        OFFLINE
      ) : (
        <EmptyState
          icon="message-square"
          title="Sign in to see your messages"
          message="Chats with hosts show here once you're signed in."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
    </Screen>
  );
}

function Loading() {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your messages">
      <Skeleton height={72} />
    </View>
  );
}

function List({ userId }: { userId: string }) {
  const chats = useConversations(userId);
  const { refetch } = chats;
  const [pulled, setPulled] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void refetch({ cancelRefetch: false });
    }, [refetch]),
  );
  const offline = chats.fetchStatus === 'paused';

  if (!chats.data) {
    if (offline) return OFFLINE;
    if (!chats.isError) return <Loading />;
    return (
      <EmptyState
        icon="alert-circle"
        title="We couldn't load your messages"
        message="Check your connection and try again."
        action={{ label: 'Try again', onPress: () => void refetch() }}
      />
    );
  }
  return (
    <FlatList
      data={chats.data}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.list}
      onRefresh={() => {
        setPulled(true);
        void refetch().finally(() => setPulled(false));
      }}
      refreshing={pulled && chats.isRefetching}
      ListHeaderComponent={
        offline || chats.isError ? (
          <Notice
            tone="warning"
            messages="We couldn't refresh your messages. This is what we last loaded."
            action={offline ? undefined : { label: 'Try again', onPress: () => void refetch() }}
          />
        ) : undefined
      }
      ListEmptyComponent={
        <EmptyState
          icon="message-square"
          title="No messages yet"
          message="Chats with hosts show here."
        />
      }
      renderItem={({ item }) => <Row chat={item} />}
    />
  );
}

function Row({ chat }: { chat: Conversation }) {
  const name = nameOf(chat);
  const when = whenShort(chat.last_message_at);
  const last = `${chat.last_is_mine ? 'You: ' : ''}${chat.last_body ?? ''}`;
  const unread = chat.unread > 0 ? `${chat.unread > 99 ? '99+' : chat.unread}` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, unread ? `${unread} unread` : null, chat.listing_title, last, when]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Avatar name={name} photoUri={null} />
      <View style={styles.words}>
        <View style={styles.top}>
          <Text variant="heading" style={styles.fill}>
            {name}
          </Text>
          <Text variant="small" color="soft">
            {when}
          </Text>
        </View>
        <Text variant="small" color="soft" numberOfLines={1}>
          {chat.listing_title}
        </Text>
        <View style={styles.top}>
          <Text variant={unread ? 'bodyStrong' : 'body'} numberOfLines={2} style={styles.fill}>
            {last}
          </Text>
          {unread ? (
            <View style={styles.badge}>
              <Text variant="small" color="white" tabular>
                {unread}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: space.xl },
  row: {
    flexDirection: 'row',
    gap: space.m,
    paddingVertical: space.l,
    borderBottomWidth: hairline,
    borderBottomColor: colors.pale,
  },
  pressed: { backgroundColor: colors.mist },
  words: { flex: 1, gap: space.xs },
  top: { flexDirection: 'row', gap: space.s, alignItems: 'center' },
  fill: { flex: 1 },
  badge: {
    backgroundColor: colors.indigo,
    borderRadius: radius.round,
    paddingHorizontal: space.s,
    minWidth: 24,
    alignItems: 'center',
  },
});
