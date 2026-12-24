// Messages (docs/07): person, stay, last message, time and unread, newest first.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { colors, hairline, radius, space } from '@/theme';
import { Avatar } from '@/ui/avatar';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';

import { useConversations } from './hooks';
import { nameOf, whenShort, type Conversation } from './present';
import { useUnsent } from './unsent';

const NOT_SENT = 'Not sent';

/** Says what is still on this phone, so nothing written here looks lost. */
function Offline() {
  const unsent = useUnsent();
  const going = unsent.filter((m) => !m.problem).length;
  const stuck = unsent.length - going;
  const words = [
    going > 0
      ? `${going === 1 ? '1 message is' : `${going} messages are`} waiting. We'll send ${going === 1 ? 'it' : 'them'} when you're back online.`
      : null,
    stuck > 0 ? `${stuck === 1 ? "1 message wasn't" : `${stuck} messages weren't`} sent.` : null,
  ].filter((w) => w !== null);
  return (
    <Scrolls>
      <EmptyState
        icon="wifi-off"
        title="No connection"
        message="You're offline. We'll load this when you're back."
      />
      {words.length > 0 ? <Notice messages={words.join(' ')} /> : null}
    </Scrolls>
  );
}

/** For everything but the list, which scrolls by itself: large text needs the room. */
function Scrolls({ children }: { children: ReactNode }) {
  return <ScrollView contentContainerStyle={styles.list}>{children}</ScrollView>;
}

export function MessagesScreen() {
  const { ready, session, keptUserId } = useSession();
  return (
    <Screen title="Messages" scroll={false}>
      {!ready ? (
        <Loading />
      ) : session ? (
        <List userId={session.user.id} />
      ) : keptUserId ? (
        <Offline />
      ) : (
        <Scrolls>
          <EmptyState
            icon="message-square"
            title="Sign in to see your messages"
            message="Chats with hosts show here once you're signed in."
            action={{ label: 'Sign in', onPress: () => askToSignIn() }}
          />
        </Scrolls>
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
  const unsent = useUnsent();

  if (!chats.data) {
    if (offline) return <Offline />;
    if (!chats.isError) return <Loading />;
    return (
      <Scrolls>
        <EmptyState
          icon="alert-circle"
          title="We couldn't load your messages"
          message="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void refetch() }}
        />
      </Scrolls>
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
            messages={
              offline
                ? "You're offline. This is what we last loaded."
                : "We couldn't refresh your messages. This is what we last loaded."
            }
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
      renderItem={({ item }) => {
        const mine = unsent.filter((m) => m.conversation_id === item.id);
        const note = mine.some((m) => m.problem)
          ? NOT_SENT
          : mine.length > 0
            ? 'Waiting to send'
            : null;
        return <Row chat={item} note={note} />;
      }}
    />
  );
}

/** `note` is about messages still on this phone. */
function Row({ chat, note }: { chat: Conversation; note: string | null }) {
  const name = nameOf(chat);
  const when = whenShort(chat.last_message_at);
  const last = `${chat.last_is_mine ? 'You: ' : ''}${chat.last_body ?? ''}`;
  const unread = chat.unread > 0 ? `${chat.unread > 99 ? '99+' : chat.unread}` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        unread ? `${unread} unread` : null,
        note,
        chat.listing_title,
        last,
        when,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Avatar name={name} photoUri={null} />
      <View style={styles.words}>
        <View style={styles.nameRow}>
          <Text variant="heading" style={styles.name}>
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
        {note ? (
          <View style={styles.note}>
            <Icon
              name={note === NOT_SENT ? 'alert-circle' : 'clock'}
              size={14}
              color={note === NOT_SENT ? 'error' : 'soft'}
            />
            <Text variant="small" color={note === NOT_SENT ? 'error' : 'soft'}>
              {note}
            </Text>
          </View>
        ) : null}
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
  // The date goes under a name that needs the room, at large text.
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.s, alignItems: 'center' },
  name: { flexGrow: 1, flexShrink: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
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
