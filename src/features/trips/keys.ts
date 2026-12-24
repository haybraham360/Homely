// Query keys for trips. Per person, so one person's trips never show for another.
export const tripKeys = {
  all: ['trips'] as const,
  list: (userId: string | null) => ['trips', userId, 'list'] as const,
  onPhone: (userId: string | null) => ['trips', userId, 'on-phone'] as const,
};
