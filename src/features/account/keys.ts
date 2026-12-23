// Query keys for the Account tab. Per person, so one person's details never show for another.
export const accountKeys = {
  profile: (userId: string) => ['account', userId, 'profile'] as const,
};
