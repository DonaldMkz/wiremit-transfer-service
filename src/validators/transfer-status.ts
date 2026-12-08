import { z } from 'zod';

export const transferStatusSchema = z.enum(['PENDING', 'PAID', 'FAILED', 'CANCELLED']);

export type TransferStatus = z.infer<typeof transferStatusSchema>;
