// One chat (docs/07): the stay on top, messages, and a box to write in. Messages are kept on the
// phone until the server has them, so nothing written with no network is lost.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { useOnline } from '@/lib/query';
import { colors, hairline, minTouch, radius, screenMargin, space, textStyles } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { IconButton } from '@/ui/icon-button';
import { MessageBubble } from '@/ui/message-bubble';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { markRead, setBlocked } from './api';
import { sendWaiting, useConversation, useMessages } from './hooks';
import { messageKeys } from './keys';
import {
  closedWords,
  hasContactDetails,
  KEEP_PAYMENT_HERE,
  MESSAGE_MAX,
  nameOf,
  newestFirst,
  PAY_ONLY_HERE,
  problemWords,
  whenFull,
  type Conversation,
  type Message,
  type Unsent,
} from './present';
import { ReportSheet } from './report-sheet';
import { addUnsent, dropUnsent, retryUnsent, useUnsent } from './unsent';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/messages');
}
const back = <IconButton icon="arrow-left" label="Back" onPress={goBack} />;

export function ChatScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { ready, session, keptUserId } = useSession();
  if (!ready) {
    return (
      <Screen title="Chat" header={back}>
        <Loading />
      </Screen>
    );
  }
  if (!session) {
    return (
      <Screen title="Chat" header={back}>
        {keptUserId ? (
          <Offline />
        ) : (
          <EmptyState
            icon="user"
            title="Sign in to see this chat"
            message="Sign in with the account you wrote from."
            action={{ label: 'Sign in', onPress: () => askToSignIn() }}
          />
        )}
      </Screen>
    );
  }
  return <Loaded key={`${session.user.id} ${id}`} id={id ?? ''} userId={session.user.id} />;
}

function Loading() {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your chat">
      <Skeleton height={160} />
    </View>
  );
}

function Offline() {
  return (
    <EmptyState
      icon="wifi-off"
      title="No connection"
      message="You're offline. We'll load this when you're back."
    />
  );
}

function Loaded({ id, userId }: { id: string; userId: string }) {
  const about = useConversation(userId, id);
  if (about.data) return <Chat chat={about.data} userId={userId} />;
  return (
    <Screen title="Chat" header={back}>
      {about.fetchStatus === 'paused' ? (
        <Offline />
      ) : about.isError ? (
        <EmptyState
          icon="alert-circle"
          title="We couldn't load this chat"
          message="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void about.refetch() }}
        />
      ) : about.data === null && !about.isFetching ? (
        <EmptyState
          icon="alert-circle"
          title="Chat not found"
          message="See your chats in Messages."
          action={{ label: 'See your messages', onPress: () => router.replace('/messages') }}
        />
      ) : (
        <Loading />
      )}
    </Screen>
  );
}

type Item = { kind: 'sent'; m: Message } | { kind: 'unsent'; m: Unsent };

function Chat({ chat, userId }: { chat: Conversation; userId: string }) {
  const client = useQueryClient();
  const name = nameOf(chat);
  const messages = useMessages(userId, chat.id, true);
  const unsent = useUnsent().filter((m) => m.conversation_id === chat.id);
  const sent = newestFirst(messages.data?.pages.flat() ?? []);
  const sentIds = new Set(sent.map((m) => m.id));
  const items: Item[] = [
    ...unsent
      .filter((m) => !sentIds.has(m.id))
      .reverse()
      .map((m) => ({ kind: 'unsent' as const, m })),
    ...sent.map((m) => ({ kind: 'sent' as const, m })),
  ];
  const [reporting, setReporting] = useState(false);
  const [remind, setRemind] = useState(false);

  // Read while the chat is open, and again whenever something new arrives in it.
  const theirs = sent.find((m) => m.sender_id !== userId);
  const theirsId = theirs?.id;
  useFocusEffect(
    useCallback(() => {
      if (!theirsId) return;
      client.setQueryData<Conversation[]>(messageKeys.list(userId), (now) =>
        now?.map((c) => (c.id === chat.id ? { ...c, unread: 0 } : c)),
      );
      void markRead(chat.id).then(() =>
        client.invalidateQueries({ queryKey: messageKeys.list(userId) }),
      );
    }, [theirsId, chat.id, userId, client]),
  );
  // Read out only what arrives while the chat is open.
  const [openedWith, setOpenedWith] = useState<string | null | undefined>(undefined);
  if (openedWith === undefined && messages.data) setOpenedWith(theirsId ?? null);
  useAnnounce(
    theirs && openedWith !== undefined && theirs.id !== openedWith
      ? `${name} said: ${theirs.body}`
      : undefined,
  );

  const block = useMutation({
    networkMode: 'always',
    mutationFn: (blocked: boolean) => setBlocked(userId, chat.other_id, blocked),
    onSuccess: () => client.invalidateQueries({ queryKey: messageKeys.all }),
    onError: () => Alert.alert('Nothing changed', 'Check your connection and try again.'),
  });

  function openMenu() {
    Alert.alert(name, undefined, [
      { text: 'Report this chat', onPress: () => setReporting(true) },
      chat.i_blocked
        ? { text: `Unblock ${name}`, onPress: () => block.mutate(false) }
        : { text: `Block ${name}`, style: 'destructive', onPress: confirmBlock },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
  function confirmBlock() {
    Alert.alert(
      `Block ${name}?`,
      "You won't be able to message each other. This doesn't cancel a booking. Contact support for help with one.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: `Block ${name}`, style: 'destructive', onPress: () => block.mutate(true) },
      ],
    );
  }

  async function send(body: string) {
    setRemind(!chat.booked && hasContactDetails(body));
    await addUnsent(userId, chat.id, body);
    void sendWaiting(client, userId);
  }
  async function again(messageId: string) {
    await retryUnsent(messageId);
    void sendWaiting(client, userId);
  }

  const offline = !useOnline();
  const closed = closedWords(chat);
  const safety = !chat.booked && !chat.i_am_host ? <Notice messages={PAY_ONLY_HERE} /> : undefined;

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          {back}
          <Text variant="heading" accessibilityRole="header" style={styles.fill}>
            {name}
          </Text>
          <IconButton icon="more-vertical" label="Report or block" onPress={openMenu} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${chat.listing_title}, ${chat.listing_area}`}
          accessibilityHint="Opens the stay"
          onPress={() => router.push({ pathname: '/stay/[id]', params: { id: chat.listing_id } })}
          style={({ pressed }) => [styles.stay, pressed && styles.pressed]}
        >
          <View style={styles.fill}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {chat.listing_title}
            </Text>
            <Text variant="small" color="soft">
              {chat.listing_area}
            </Text>
          </View>
          <Icon name="chevron-right" color="soft" />
        </Pressable>

        {messages.data === undefined && items.length === 0 ? (
          <View style={styles.middle}>
            {offline ? (
              <Offline />
            ) : messages.isError ? (
              <EmptyState
                icon="alert-circle"
                title="We couldn't load this chat"
                message="Check your connection and try again."
                action={{ label: 'Try again', onPress: () => void messages.refetch() }}
              />
            ) : (
              <Loading />
            )}
          </View>
        ) : items.length === 0 ? (
          <View style={styles.middle}>
            {safety}
            <Text color="soft">Ask {name} about the stay, or say when you plan to arrive.</Text>
          </View>
        ) : (
          <FlatList
            // Newest at the bottom, where it opens.
            inverted
            data={items}
            keyExtractor={(i) => i.m.id}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onEndReached={() => {
              if (messages.hasNextPage && !messages.isFetchingNextPage) {
                void messages.fetchNextPage();
              }
            }}
            // Drawn at the top, because the list is upside down.
            ListFooterComponent={
              messages.isFetchingNextPage ? <Loading /> : messages.hasNextPage ? undefined : safety
            }
            renderItem={({ item }) =>
              item.kind === 'sent' ? (
                <MessageBubble
                  text={item.m.body}
                  mine={item.m.sender_id === userId}
                  senderName={name}
                  time={whenFull(item.m.created_at)}
                />
              ) : (
                <UnsentBubble
                  m={item.m}
                  offline={offline}
                  onRetry={() => void again(item.m.id)}
                  onDelete={() => void dropUnsent(item.m.id)}
                />
              )
            }
          />
        )}

        <View style={styles.bottom}>
          {(offline || messages.isError) && messages.data ? (
            <Text variant="small" color="soft">
              {offline
                ? "You're offline. New messages show when you're back."
                : "We couldn't check for new messages."}
            </Text>
          ) : null}
          {remind ? <Notice tone="warning" messages={KEEP_PAYMENT_HERE} /> : null}
          {closed ? <Text color="soft">{closed}</Text> : <Composer name={name} onSend={send} />}
        </View>
      </KeyboardAvoidingView>
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        userId={userId}
        target={{ conversation_id: chat.id }}
        title="Report this chat"
      />
    </SafeAreaView>
  );
}

function UnsentBubble({
  m,
  offline,
  onRetry,
  onDelete,
}: {
  m: Unsent;
  offline: boolean;
  onRetry: () => void;
  onDelete: () => void;
}) {
  if (m.problem === null) {
    return <MessageBubble text={m.body} mine time="" status={offline ? 'waiting' : 'sending'} />;
  }
  return (
    <View style={styles.failed}>
      <MessageBubble text={m.body} mine time="" status="failed" onRetry={onRetry} />
      <Text variant="small" color="error" align="right">
        {problemWords(m.problem)}
      </Text>
      <Button label="Delete" variant="quiet" onPress={onDelete} />
    </View>
  );
}

function Composer({ name, onSend }: { name: string; onSend: (body: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const empty = text.trim().length === 0;
  return (
    <View style={styles.composer}>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        maxLength={MESSAGE_MAX}
        placeholder="Write a message"
        placeholderTextColor={colors.soft}
        accessibilityLabel={`Message to ${name}`}
        style={styles.input}
      />
      <IconButton
        icon="send"
        label="Send"
        variant="solid"
        size={44}
        disabled={empty}
        onPress={() => {
          if (empty) return;
          setText('');
          void onSend(text);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.white },
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.s,
  },
  stay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: minTouch,
    paddingHorizontal: screenMargin,
    paddingVertical: space.m,
    borderBottomWidth: hairline,
    borderBottomColor: colors.pale,
  },
  pressed: { backgroundColor: colors.mist },
  middle: { flex: 1, padding: screenMargin, gap: space.l },
  list: { paddingHorizontal: screenMargin, paddingVertical: space.m },
  failed: { alignItems: 'flex-end', gap: space.s, marginBottom: space.m },
  bottom: {
    paddingHorizontal: screenMargin,
    paddingVertical: space.s,
    gap: space.s,
    borderTopWidth: hairline,
    borderTopColor: colors.pale,
  },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  input: {
    ...textStyles.body,
    flex: 1,
    color: colors.ink,
    minHeight: minTouch,
    maxHeight: 140,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: radius.input,
    paddingHorizontal: space.m,
    paddingVertical: space.m,
  },
});
