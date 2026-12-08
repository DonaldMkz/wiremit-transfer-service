import { Router } from 'express';

import { createTransfer, InvalidTransferError } from '../services/transfers';
import { createTransferSchema } from '../validators/create-transfer';

export const transfersRouter = Router();

transfersRouter.post('/transfers', async (request, response) => {
  const result = createTransferSchema.safeParse(request.body);

  if (!result.success) {
    response.status(400).json({
      error: 'Provide valid customerId, recipientId and amount fields only.',
    });
    return;
  }

  try {
    const transfer = await createTransfer(result.data);
    response.status(201).json(transfer);
  } catch (error) {
    if (error instanceof InvalidTransferError) {
      response.status(400).json({ error: error.message });
      return;
    }
    throw error;
  }
});
