// The Messages list and one chat (docs/07, docs/09).
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, type AlertButton } from 'react-native';

import { useSession } from '../account/session';
import {
  fetchConversation,
  fetchConversations,
  fetchMessages,
  markRead,
  sendMessage,
  sendReport,
  setBlocked,
  startConversation,
  StartError,
} from '../messages/api';
import { ChatScreen } from '../messages/chat-screen';
import { addToChat } from '../messages/hooks';
import { MessageHost } from '../messages/message-host';
import { MessagesScreen } from '../messages/messages-screen';
import type { Conversation, Message } from '../messages/present';
import { addUnsent, forgetUnsent } from '../messages/unsent';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/dates', () => ({
  ...jest.requireActual('@/lib/dates'),
  todayInLagos: (ms?: number) =>
    ms === undefined ? '2026-12-24' : jest.requireActual('@/lib/dates').todayInLagos(ms),
}));
jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('../messages/api', () => ({
  ...jest.requireActual('../messages/api'),
  fetchConversations: jest.fn(),
  fetchConversation: jest.fn(),
  fetchMessages: jest.fn(),
  sendMessage: jest.fn(),
  markRead: jest.fn(async () => {}),
  setBlocked: jest.fn(async () => {}),
  sendReport: jest.fn(async () => {}),
  startConversation: jest.fn(),
}));

const chat = (over: Partial<Conversation> = {}): Conversation => ({
  id: 'chat-1',
  listing_id: 'stay-1',
  listing_title: 'Quiet flat in Lekki',
  listing_area: 'Lekki Phase 1',
  i_am_host: false,
  other_id: 'host-1',
  other_first_name: 'Ngozi',
  last_message_at: '2026-12-24T09:05:00+00:00',
  last_body: 'Yes, for two cars.',
  last_is_mine: false,
  unread: 2,
  i_blocked: false,
  can_send: true,
  booked: false,
  ...over,
});
const message = (over: Partial<Message> = {}): Message => ({
  id: 'm1',
  conversation_id: 'chat-1',
  sender_id: 'host-1',
  body: 'Yes, for two cars.',
  created_at: '2026-12-24T09:05:00+00:00',
  ...over,
});

let client: QueryClient;
const wrap = (children: ReactNode) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const button = (name: string | RegExp) => screen.findByRole('button', { name });
/** Presses these choices, one for each Alert that opens. */
function answer(...texts: string[]) {
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons?: AlertButton[]) => {
    const text = texts.shift();
    if (text) buttons?.find((b) => b.text === text)?.onPress?.();
  });
}
async function write(text: string) {
  await fireEvent.changeText(await screen.findByLabelText('Message to Ngozi'), text);
  await fireEvent.press(await button('Send'));
}

beforeEach(async () => {
  jest.clearAllMocks();
  await forgetUnsent();
  onlineManager.setOnline(true);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'chat-1' });
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: { user: { id: 'me' } },
    keptUserId: 'me',
  } as unknown as ReturnType<typeof useSession>);
  jest.mocked(fetchConversations).mockResolvedValue([chat()]);
  jest.mocked(fetchConversation).mockResolvedValue(chat());
  jest.mocked(fetchMessages).mockResolvedValue([message()]);
  jest.mocked(sendMessage).mockImplementation(async (userId, m) => ({
    sent: message({
      id: m.id,
      body: m.body,
      sender_id: userId,
      created_at: '2026-12-24T09:06:00+00:00',
    }),
  }));
});
afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
});

describe('the list', () => {
  it('shows who, which stay, the last message, the time and unread, and opens the chat', async () => {
    await render(wrap(<MessagesScreen />));
    const row = await button('Ngozi, 2 unread, Quiet flat in Lekki, Yes, for two cars., 10:05 am');
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'chat-1' } });
  });

  it('empty, failed and offline each say what is going on', async () => {
    jest.mocked(fetchConversations).mockResolvedValue([]);
    const view = await render(wrap(<MessagesScreen />));
    expect(await screen.findByText('No messages yet')).toBeOnTheScreen();
    await view.unmount();
    client.clear();
    jest.mocked(fetchConversations).mockRejectedValue(new Error('down'));
    const failed = await render(wrap(<MessagesScreen />));
    expect(await button('Try again')).toBeOnTheScreen();
    await failed.unmount();
    client.clear();
    onlineManager.setOnline(false);
    await render(wrap(<MessagesScreen />));
    expect(await screen.findByText('No connection')).toBeOnTheScreen();
  });
});

describe('a chat', () => {
  it('shows the stay, the messages and the safety line, and marks it read', async () => {
    await render(wrap(<ChatScreen />));
    expect(await screen.findByText('Yes, for two cars.')).toBeOnTheScreen();
    expect(screen.getByText(/Never send money to a host directly/)).toBeOnTheScreen();
    await waitFor(() => expect(markRead).toHaveBeenCalledWith('chat-1', 'm1'));
    await fireEvent.press(await button('Quiet flat in Lekki, Lekki Phase 1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/stay/[id]', params: { id: 'stay-1' } });
  });

  it('sends a message once, and clears the box', async () => {
    await render(wrap(<ChatScreen />));
    await write('Is there a gym?');
    expect(await screen.findByLabelText('You said: Is there a gym? 10:06 am')).toBeOnTheScreen();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Message to Ngozi')).toHaveProp('value', '');
  });

  it('a message arriving live shows at once and is marked read', async () => {
    await render(wrap(<ChatScreen />));
    await screen.findByText('Yes, for two cars.');
    await waitFor(() => expect(markRead).toHaveBeenCalledTimes(1));
    const live = message({ id: 'm2', body: 'And a gym.', created_at: '2026-12-24T09:07:00+00:00' });
    await act(async () => addToChat(client, 'me', live));
    await act(async () => addToChat(client, 'me', live));
    expect(await screen.findAllByText('And a gym.')).toHaveLength(1);
    await waitFor(() => expect(markRead).toHaveBeenCalledTimes(2));
  });

  it.each(['during the first load', 'during a later read'])(
    'a message sent %s is not lost when an older answer lands',
    async (when) => {
      let land!: (m: Message[]) => void;
      const slow = () => new Promise<Message[]>((ok) => (land = ok));
      if (when === 'during the first load') jest.mocked(fetchMessages).mockImplementation(slow);
      await render(wrap(<ChatScreen />));
      await screen.findByLabelText('Message to Ngozi');
      if (when === 'during a later read') {
        await screen.findByText('Yes, for two cars.');
        jest.mocked(fetchMessages).mockImplementation(slow);
        await act(async () => void client.invalidateQueries());
      }
      await write('Still here');
      expect(await screen.findByText('Still here')).toBeOnTheScreen();
      await act(async () => land([message()]));
      expect(await screen.findByText('Yes, for two cars.')).toBeOnTheScreen();
      expect(screen.getAllByText('Still here')).toHaveLength(1);
    },
  );

  it('reopened offline, it still shows what is waiting, in the list and in the chat', async () => {
    onlineManager.setOnline(false);
    await addUnsent('me', 'chat-1', 'Is there a gym?');
    const list = await render(wrap(<MessagesScreen />));
    expect(await screen.findByText(/1 message is waiting/)).toBeOnTheScreen();
    await list.unmount();
    await render(wrap(<ChatScreen />));
    expect(await screen.findByText('Is there a gym?')).toBeOnTheScreen();
  });

  it('keeps what was typed when the person leaves and comes back', async () => {
    const view = await render(wrap(<ChatScreen />));
    await fireEvent.changeText(await screen.findByLabelText('Message to Ngozi'), 'Half a thou');
    await view.unmount();
    await render(wrap(<ChatScreen />));
    expect(await screen.findByLabelText('Message to Ngozi')).toHaveProp('value', 'Half a thou');
  });

  it('while there is no answer it says it keeps trying', async () => {
    jest.mocked(sendMessage).mockResolvedValue({ later: true });
    await render(wrap(<ChatScreen />));
    await write('Hello');
    expect(
      await screen.findByLabelText("You said: Hello. Not sent yet. We'll keep trying."),
    ).toBeOnTheScreen();
  });

  it('with no network it keeps the message and says when it will go', async () => {
    jest.mocked(sendMessage).mockResolvedValue({ later: true });
    await render(wrap(<ChatScreen />));
    await screen.findByText('Yes, for two cars.');
    await act(async () => onlineManager.setOnline(false));
    await write('We land at 9');
    expect(
      await screen.findByLabelText("You said: We land at 9. Sends when you're back online"),
    ).toBeOnTheScreen();
  });

  it('a refused message stays with Try again, and can be deleted', async () => {
    jest.mocked(sendMessage).mockResolvedValue({ problem: 'unavailable' });
    await render(wrap(<ChatScreen />));
    await write('Hello');
    expect(await screen.findByText(/We couldn't send this message/)).toBeOnTheScreen();
    await fireEvent.press(await button('Try again'));
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
    answer('Delete');
    await fireEvent.press(await button('Delete'));
    await waitFor(() => expect(screen.queryByText('Hello')).toBeNull());
  });

  it('a phone number before booking still goes, with a reminder; after booking, no reminder', async () => {
    const view = await render(wrap(<ChatScreen />));
    await write('Call me on 08031234567');
    expect(await screen.findByText(/Keep payment on Homely/)).toBeOnTheScreen();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    await view.unmount();
    client.clear();
    jest.mocked(fetchConversation).mockResolvedValue(chat({ booked: true }));
    await render(wrap(<ChatScreen />));
    await write('Call me on 08031234567');
    expect(screen.queryByText(/Keep payment on Homely/)).toBeNull();
    expect(screen.queryByText(/Never send money/)).toBeNull();
  });

  it('blocking asks first, says a booking is not cancelled, then closes the box', async () => {
    await render(wrap(<ChatScreen />));
    await screen.findByText('Yes, for two cars.');
    answer('Block Ngozi', 'Block Ngozi');
    jest.mocked(fetchConversation).mockResolvedValue(chat({ i_blocked: true, can_send: false }));
    await fireEvent.press(await button('More options'));
    expect(Alert.alert).toHaveBeenLastCalledWith(
      'Block Ngozi?',
      expect.stringContaining("doesn't cancel a booking"),
      expect.anything(),
    );
    expect(setBlocked).toHaveBeenCalledWith('me', 'host-1', true);
    expect(await screen.findByText(/You blocked Ngozi/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Message to Ngozi')).toBeNull();
  });

  it("someone else's chat is not found, and a deleted person is named as such", async () => {
    jest.mocked(fetchConversation).mockResolvedValue(null);
    const view = await render(wrap(<ChatScreen />));
    expect(await screen.findByText('Chat not found')).toBeOnTheScreen();
    await view.unmount();
    client.clear();
    jest
      .mocked(fetchConversation)
      .mockResolvedValue(chat({ other_first_name: null, can_send: false }));
    await render(wrap(<ChatScreen />));
    expect(await screen.findByRole('header', { name: 'Deleted user' })).toBeOnTheScreen();
    expect(screen.getByText(/This account was deleted/)).toBeOnTheScreen();
  });

  it('a report needs a reason, and carries the details', async () => {
    await render(wrap(<ChatScreen />));
    await screen.findByText('Yes, for two cars.');
    answer('Report this chat');
    await fireEvent.press(await button('More options'));
    expect(await button('Send report')).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'Asked me to pay outside Homely' }));
    await fireEvent.changeText(screen.getByLabelText('Details (optional)'), 'Bank transfer');
    await fireEvent.press(await button('Send report'));
    await waitFor(() =>
      expect(sendReport).toHaveBeenCalledWith(
        'me',
        { conversation_id: 'chat-1' },
        'Asked me to pay outside Homely: Bank transfer',
      ),
    );
  });
});

it('"Message Ngozi" opens the chat, or says why it cannot', async () => {
  jest.mocked(startConversation).mockResolvedValueOnce('chat-9');
  await render(wrap(<MessageHost listingId="stay-1" host="Ngozi" />));
  await fireEvent.press(await button('Message Ngozi'));
  await waitFor(() =>
    expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'chat-9' } }),
  );
  jest.mocked(startConversation).mockRejectedValue(new StartError('offline'));
  await fireEvent.press(await button('Message Ngozi'));
  expect(await screen.findByText(/You're offline/)).toBeOnTheScreen();
});
