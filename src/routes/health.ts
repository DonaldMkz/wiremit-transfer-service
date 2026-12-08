import { Router } from 'express';

import { pool } from '../config/database';

export const healthRouter = Router();

healthRouter.get('/health', async (_request, response) => {
  try {
    // Check the database on each request so an outage changes the health status.
    await pool.query('SELECT 1');
    response.status(200).json({ status: 'ok' });
  } catch {
    response.status(503).json({ error: 'Database is unavailable.' });
  }
});
