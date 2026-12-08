import { z } from 'zod';

// PostgreSQL BIGINT IDs may be too large to represent safely as JavaScript numbers.
const idSchema = z
  .union([
    z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .pipe(z.string().refine((value) => BigInt(value) <= 9223372036854775807n)),
  ])
  .transform(String);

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
