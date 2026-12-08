import { Router } from 'express';

import {
  cancelTransfer,
  createTransfer,
  getTransfer,
  InvalidTransferError,
} from '../services/transfers';
import { createTransferSchema } from '../validators/create-transfer';
import { idSchema } from '../validators/id';

export const transfersRouter = Router();

transfersRouter.get('/transfers/:id', async (request, response) => {
  const result = idSchema.safeParse(request.params.id);

  if (!result.success) {
    response
      .status(400)
      .json({ error: 'Transfer ID must be a positive integer within the BIGINT range.' });
    return;
  }

  const transfer = await getTransfer(result.data);

  if (!transfer) {
    response.status(404).json({ error: 'Transfer not found.' });
    return;
  }

  response.status(200).json(transfer);
});

transfersRouter.patch('/transfers/:id/cancel', async (request, response) => {
  const id = idSchema.safeParse(request.params.id);

  if (!id.success) {
    response
      .status(400)
      .json({ error: 'Transfer ID must be a positive integer within the BIGINT range.' });
    return;
  }

  const result = await cancelTransfer(id.data);

  if (result.outcome === 'not_found') {
    response.status(404).json({ error: 'Transfer not found.' });
    return;
  }

  if (result.outcome === 'conflict') {
    response.status(409).json({ error: 'Only pending transfers can be cancelled.' });
    return;
  }

  response.status(200).json(result.transfer);
});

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
