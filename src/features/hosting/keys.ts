// Query keys for hosting. Per person, so one host's bookings never show for another.
export const hostingKeys = {
  all: ['hosting'] as const,
  role: (userId: string) => ['hosting', userId, 'role'] as const,
  onPhone: (userId: string) => ['hosting', userId, 'on-phone'] as const,
  home: (userId: string) => ['hosting', userId, 'home'] as const,
  nights: (userId: string, stayId: string, from: string) =>
    ['hosting', userId, 'nights', stayId, from] as const,
};
