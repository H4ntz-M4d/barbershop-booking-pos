import { TRPCError } from '@trpc/server';
import { ERROR_CODES, type ErrorReason } from '@barbershop/shared';

export class DomainError extends TRPCError {
  constructor(readonly reason: ErrorReason) {
    super({ code: ERROR_CODES[reason], message: reason });
  }
}
