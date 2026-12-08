import express from 'express';
import type { ErrorRequestHandler } from 'express';
import path from 'node:path';

import { customersRouter } from './routes/customers';
import { healthRouter } from './routes/health';
import { transfersRouter } from './routes/transfers';

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

app.use(healthRouter);
app.use(transfersRouter);
app.use(customersRouter);

app.use(express.static(path.resolve(__dirname, '../public')));

app.use((_request, response) => {
  response.status(404).json({ error: 'Route not found.' });
});

const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof Error && 'status' in error) {
    if (error.status === 400) {
      response.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }

    if (error.status === 413) {
      response.status(413).json({ error: 'Request body is too large.' });
      return;
    }
  }

  console.error('An unexpected request error occurred.');
  response.status(500).json({ error: 'Internal server error.' });
};

app.use(errorHandler);
