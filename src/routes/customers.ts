import { Router } from 'express';
import { z } from 'zod';

import { getCustomersWithRecipients } from '../services/customers';
import { getCustomerTransfers } from '../services/transfers';
import { idSchema } from '../validators/id';
import { transferStatusSchema } from '../validators/transfer-status';

export const customersRouter = Router();

const historyQuerySchema = z.strictObject({
  status: transferStatusSchema.optional(),
});

customersRouter.get('/customers', async (_request, response) => {
  response.status(200).json(await getCustomersWithRecipients());
});

customersRouter.get('/customers/:id/transfers', async (request, response) => {
  const id = idSchema.safeParse(request.params.id);

  if (!id.success) {
    response
      .status(400)
      .json({ error: 'Customer ID must be a positive integer within the BIGINT range.' });
    return;
  }

  const query = historyQuerySchema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({
      error: 'The only supported query parameter is status: PENDING, PAID, FAILED or CANCELLED.',
    });
    return;
  }

  const transfers = await getCustomerTransfers(id.data, query.data.status);

  if (!transfers) {
    response.status(404).json({ error: 'Customer not found.' });
    return;
  }

  response.status(200).json(transfers);
});
