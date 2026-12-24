// Query keys for chats. Per person, so one person's messages never show for another.
export const messageKeys = {
  all: ['messages'] as const,
  list: (userId: string) => ['messages', userId, 'list'] as const,
  about: (userId: string, id: string) => ['messages', userId, 'about', id] as const,
  recent: (userId: string, id: string) => ['messages-recent', userId, id] as const,
  chat: (userId: string, id: string) => ['messages', userId, 'chat', id] as const,
};
