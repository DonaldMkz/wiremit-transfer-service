import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url().refine((value) => {
    const protocol = new URL(value).protocol;
    return protocol === 'postgres:' || protocol === 'postgresql:';
  }),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  // Report the setting names without printing credentials from their values.
  const fields = result.error.issues.map((issue) => issue.path.join('.'));
  throw new Error(`Invalid environment settings: ${fields.join(', ')}`);
}

export const env = result.data;
