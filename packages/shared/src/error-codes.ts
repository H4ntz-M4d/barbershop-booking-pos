export const ERROR_CODES = {
  VALIDATION_ERROR: "BAD_REQUEST",
  RATE_LIMITED: "TOO_MANY_REQUESTS",
  SLOT_UNAVAILABLE: "CONFLICT",
} as const;

export type ErrorReason = keyof typeof ERROR_CODES;