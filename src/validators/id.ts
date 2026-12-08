import { z } from 'zod';

// PostgreSQL BIGINT IDs may be too large to represent safely as JavaScript numbers.
export const idSchema = z
  .union([
    z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .pipe(z.string().refine((value) => BigInt(value) <= 9223372036854775807n)),
  ])
  .transform(String);
