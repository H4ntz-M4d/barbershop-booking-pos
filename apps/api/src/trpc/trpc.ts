import { ErrorReason } from '@barbershop/shared';
import { initTRPC, TRPCError } from '@trpc/server';
import { DomainError } from '../common/domain-error.js';

function getReason(error: TRPCError): ErrorReason | null {
  if (error instanceof DomainError) {
    return error.reason;
  }
  if (error.code === 'BAD_REQUEST') {
    return 'VALIDATION_ERROR';
  }
  return null;
}

const t = initTRPC.create({
  isDev: false,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      message:
        error.code === 'INTERNAL_SERVER_ERROR'
          ? 'Internal server error'
          : shape.message,
      data: { ...shape.data, reason: getReason(error) },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const createCallerFactory = t.createCallerFactory;
