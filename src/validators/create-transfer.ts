import { z } from 'zod';

import { idSchema } from './id';

export const createTransferSchema = z.strictObject({
  customerId: idSchema,
  recipientId: idSchema,
  amount: z.union([
    z.number(),
    z
      .string()
      .max(32)
      .regex(/^\d+(?:\.\d{1,2})?$/),
  ]),
});

export type CreateTransferInput = z.infer<typeof createTransferSchema>;
