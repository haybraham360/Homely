// Query keys for booking and paying. Per booking, so polling one never shows another.
export const bookingKeys = {
  booking: (id: string) => ['booking', id] as const,
};
