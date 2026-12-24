// One chat (docs/07): the stay on top, messages, and a box to write in. Messages are kept on the
// phone until the server has them, so nothing written with no network is lost.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { PushOffer } from '@/features/notifications/push-offer';
import { useOnline } from '@/lib/query';
import { colors, hairline, minTouch, radius, screenMargin, space, textStyles } from '@/theme';
import { Alert } from '@/ui/alert';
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
import { refreshList, sendWaiting, useConversation, useMessages, useRecent } from './hooks';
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
import { addUnsent, drafts, dropUnsent, retryUnsent, useUnsent } from './unsent';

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
          <OfflineChat id={id ?? ''} />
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

/** The chat can't be read, but what was written here is still on the phone. */
function Waiting({ id }: { id: string }) {
  return useUnsent()
    .filter((m) => m.conversation_id === id)
    .map((m) => (
      <MessageBubble
        key={m.id}
        text={m.body}
        mine
        time=""
        status={m.problem ? 'failed' : 'waiting'}
      />
    ));
}

function OfflineChat({ id }: { id: string }) {
  return (
    <>
      <Offline />
      <Waiting id={id} />
    </>
  );
}

function Loaded({ id, userId }: { id: string; userId: string }) {
  const about = useConversation(userId, id);
  if (about.data) return <Chat chat={about.data} userId={userId} />;
  return (
    <Screen title="Chat" header={back}>
      {about.fetchStatus === 'paused' ? (
        <OfflineChat id={id} />
      ) : about.isError ? (
        <>
          <EmptyState
            icon="alert-circle"
            title="We couldn't load this chat"
            message="Check your connection and try again."
            action={{ label: 'Try again', onPress: () => void about.refetch() }}
          />
          <Waiting id={id} />
        </>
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
  const recent = useRecent(userId, chat.id);
  const sent = newestFirst([...(messages.data?.pages.flat() ?? []), ...recent]);
  const sentIds = new Set(sent.map((m) => m.id));
  const items: Item[] = [
    ...unsent
      .filter((m) => !sentIds.has(m.id))
      .reverse()
      .map((m) => ({ kind: 'unsent' as const, m })),
    ...sent.map((m) => ({ kind: 'sent' as const, m })),
  ];
  const reduceMotion = useReducedMotion();
  const list = useRef<ComponentRef<typeof FlatList<Item>>>(null);
  const [reporting, setReporting] = useState(false);
  const [remind, setRemind] = useState(false);

  // The server turned out to have it, such as after an answer was lost.
  const settled = unsent
    .filter((m) => sentIds.has(m.id))
    .map((m) => m.id)
    .join();
  useEffect(() => {
    if (settled) settled.split(',').forEach((x) => void dropUnsent(x));
  }, [settled]);

  const theirs = sent.find((m) => m.sender_id !== userId);
  const theirsId = theirs?.id;
  useMarkRead(chat.id, userId, theirsId);
  const loaded = messages.data !== undefined;
  useReadOut(loaded, name, theirs, sent[0]?.created_at);

  // Refused: the other person may have blocked, so look again before offering the box.
  const refused = unsent.some((m) => m.problem === 'refused');
  useEffect(() => {
    if (refused) {
      void client.invalidateQueries({ queryKey: messageKeys.about(userId, chat.id) });
    }
  }, [refused, client, userId, chat.id]);

  const block = useMutation({
    networkMode: 'always',
    mutationFn: (blocked: boolean) => setBlocked(userId, chat.other_id, blocked),
    onSuccess: () => client.invalidateQueries({ queryKey: messageKeys.all }),
    onError: () => Alert.alert('Nothing changed', 'Check your connection and try again.'),
  });

  function openMenu() {
    Alert.alert(name, undefined, [
      { text: 'Report this chat', onPress: () => setReporting(true) },
      ...(chat.i_blocked
        ? [{ text: `Unblock ${name}`, onPress: () => block.mutate(false) }]
        : chat.other_first_name === null
          ? []
          : [{ text: `Block ${name}`, style: 'destructive' as const, onPress: confirmBlock }]),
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
    const warn = !chat.booked && hasContactDetails(body);
    setRemind(warn);
    if (warn) AccessibilityInfo.announceForAccessibility(KEEP_PAYMENT_HERE);
    await addUnsent(userId, chat.id, body);
    list.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
    void sendWaiting(client, userId);
  }
  function remove(messageId: string) {
    Alert.alert('Delete this message?', "It hasn't been sent.", [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void dropUnsent(messageId) },
    ]);
  }
  async function again(messageId: string) {
    await retryUnsent(messageId);
    void sendWaiting(client, userId);
  }

  const offline = !useOnline();
  const closed = closedWords(chat);
  const safety = !chat.booked && !chat.i_am_host ? <Notice messages={PAY_ONLY_HERE} /> : undefined;

  // Very large text leaves little room: the stay then scrolls away with the messages.
  const large = useLargeText();
  const stay = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${chat.listing_title}, ${chat.listing_area}`}
      accessibilityHint="Opens the stay"
      onPress={() => router.push({ pathname: '/stay/[id]', params: { id: chat.listing_id } })}
      style={({ pressed }) => [
        styles.stay,
        // The list has the margin already.
        large && styles.stayInList,
        pressed && styles.pressed,
      ]}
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
  );
  // At the top of the chat: how loading went, then the safety line.
  const top = (
    <View style={styles.top}>
      {large ? stay : null}
      {messages.data === undefined ? (
        offline ? (
          <Offline />
        ) : messages.isError ? (
          <Notice
            tone="error"
            messages="We couldn't load this chat."
            action={{ label: 'Try again', onPress: () => void messages.refetch() }}
          />
        ) : (
          <Loading />
        )
      ) : messages.isFetchingNextPage ? (
        <Loading />
      ) : messages.isFetchNextPageError ? (
        <Notice
          tone="warning"
          messages="We couldn't load older messages."
          action={{ label: 'Try again', onPress: () => void messages.fetchNextPage() }}
        />
      ) : messages.hasNextPage ? null : (
        safety
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <View style={styles.header}>
          {back}
          <Text variant="heading" accessibilityRole="header" style={styles.fill}>
            {name}
          </Text>
          <IconButton icon="more-vertical" label="More options" onPress={openMenu} />
        </View>
        {large ? null : stay}

        {items.length === 0 ? (
          <ScrollView
            style={styles.fill}
            contentContainerStyle={styles.middle}
            keyboardShouldPersistTaps="handled"
          >
            {top}
            {loaded ? (
              <Text color="soft">Ask {name} about the stay, or say when you plan to arrive.</Text>
            ) : null}
          </ScrollView>
        ) : (
          <FlatList
            ref={list}
            // Newest at the bottom, where it opens.
            inverted
            data={items}
            keyExtractor={(i) => i.m.id}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onEndReached={() => {
              if (
                messages.hasNextPage &&
                !messages.isFetchingNextPage &&
                !messages.isFetchNextPageError
              ) {
                void messages.fetchNextPage();
              }
            }}
            // Drawn under the newest message, because the list is upside down. In here so the
            // box to write in always keeps its room.
            ListHeaderComponent={
              <>
                {remind ? <Notice tone="warning" messages={KEEP_PAYMENT_HERE} /> : null}
                {!closed && sent.some((m) => m.sender_id === userId) ? (
                  <PushOffer userId={userId} why={`Get a notification when ${name} replies.`} />
                ) : null}
              </>
            }
            // And this at the top.
            ListFooterComponent={top}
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
                  onDelete={() => remove(item.m.id)}
                />
              )
            }
          />
        )}

        <View style={styles.bottom}>
          {loaded && offline ? (
            <Text variant="small" color="soft">
              {"You're offline. New messages show when you're back."}
            </Text>
          ) : loaded && messages.isError && !messages.isFetchNextPageError ? (
            <Notice
              tone="warning"
              messages="We couldn't check for new messages."
              action={{ label: 'Try again', onPress: () => void messages.refetch() }}
            />
          ) : null}
          {closed ? (
            <>
              <Text color="soft">{closed}</Text>
              {chat.i_blocked && chat.other_first_name !== null ? (
                <Button
                  label={`Unblock ${name}`}
                  variant="quiet"
                  loading={block.isPending}
                  onPress={() => block.mutate(false)}
                />
              ) : null}
            </>
          ) : (
            <Composer chatId={chat.id} name={name} onSend={send} />
          )}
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

const FULL = 'That is as long as one message can be. Send the rest in another.';

/**
 * Marks read up to the newest message shown, only while the chat is really on screen. Waits for a
 * connection by itself, and tries again when the app comes back to the front.
 */
function useMarkRead(chatId: string, userId: string, seenId: string | undefined) {
  const client = useQueryClient();
  const { mutate: read } = useMutation({
    mutationFn: (seen: string) => markRead(chatId, seen),
    retry: 3,
    onSuccess: () => refreshList(client, userId),
  });
  useFocusEffect(
    useCallback(() => {
      if (!seenId) return;
      const seen = () => {
        const now = AppState.currentState;
        if (now === 'background' || now === 'inactive') return;
        client.setQueryData<Conversation[]>(messageKeys.list(userId), (chats) =>
          chats?.map((c) => (c.id === chatId ? { ...c, unread: 0 } : c)),
        );
        read(seenId);
      };
      seen();
      const app = AppState.addEventListener('change', seen);
      return () => app.remove();
    }, [seenId, chatId, userId, client, read]),
  );
}

/**
 * Reads out what arrives while the chat is on screen. Only what is newer than everything shown
 * before: older messages also load, when scrolling back.
 */
function useReadOut(loaded: boolean, name: string, theirs?: Message, newestAt?: string) {
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
      };
    }, []),
  );
  const upTo = useRef<string | null>(null);
  const id = theirs?.id;
  const at = theirs?.created_at;
  const body = theirs?.body;
  useEffect(() => {
    if (!loaded) return;
    if (upTo.current !== null && id && at && at > upTo.current && focused.current) {
      AccessibilityInfo.announceForAccessibility(`${name} said: ${body}`);
    }
    if (upTo.current === null || (newestAt ?? '') > upTo.current) upTo.current = newestAt ?? '';
  }, [loaded, id, at, body, name, newestAt]);
}

function useLargeText(): boolean {
  return useWindowDimensions().fontScale > 1.4;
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
  useAnnounce(m.problem ? `Not sent: ${m.body}. ${problemWords(m.problem)}` : undefined);
  if (m.problem === null) {
    const status = offline ? 'waiting' : m.tried ? 'retrying' : 'sending';
    return <MessageBubble text={m.body} mine time="" status={status} />;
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

function Composer({
  chatId,
  name,
  onSend,
}: {
  chatId: string;
  name: string;
  onSend: (body: string) => Promise<void>;
}) {
  const [text, setText] = useState(() => drafts.get(chatId) ?? '');
  const [focused, setFocused] = useState(false);
  function change(next: string) {
    setText(next);
    if (next) drafts.set(chatId, next);
    else drafts.delete(chatId);
  }
  const empty = text.trim().length === 0;
  const full = text.length >= MESSAGE_MAX;
  useAnnounce(full ? FULL : undefined);
  return (
    <View style={styles.words}>
      {full ? (
        <Text variant="small" color="error">
          {FULL}
        </Text>
      ) : null}
      <View style={styles.composer}>
        <TextInput
          value={text}
          onChangeText={change}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          multiline
          maxLength={MESSAGE_MAX}
          placeholder="Write a message"
          placeholderTextColor={colors.soft}
          accessibilityLabel={`Message to ${name}`}
          style={[styles.input, focused && styles.focused]}
        />
        <IconButton
          icon="send"
          label="Send"
          variant="solid"
          size={44}
          disabled={empty}
          onPress={() => {
            if (empty) return;
            change('');
            void onSend(text);
          }}
        />
      </View>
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
  stayInList: { paddingHorizontal: 0 },
  pressed: { backgroundColor: colors.mist },
  middle: { padding: screenMargin, gap: space.l },
  top: { gap: space.l, marginBottom: space.m },
  words: { gap: space.xs },
  focused: { borderColor: colors.indigo },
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
