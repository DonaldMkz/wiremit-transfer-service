import { Pool } from 'pg';

import { env } from './env';

// Reuse connections across requests instead of opening one for every query.
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
});

pool.on('error', () => {
  console.error('An idle database connection failed.');
});
