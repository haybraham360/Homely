// Query keys for saved stays. Each is per person, so one person's saves never show for another.
export const savedKeys = {
  all: ['saved'] as const,
  ids: (userId: string | null) => ['saved', userId, 'ids'] as const,
  list: (userId: string | null) => ['saved', userId, 'list'] as const,
};
