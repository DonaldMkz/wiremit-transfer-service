import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

// Keep these HTTP tests independent of a running database and local credentials.
vi.mock('../../src/config/database', () => ({ pool: { query } }));

import { app } from '../../src/app';

describe('GET /health', () => {
  beforeEach(() => {
    query.mockReset();
  });

  it('returns 200 after checking database connectivity', async () => {
    query.mockResolvedValue({ rows: [{ '?column?': 1 }] });

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(query).toHaveBeenCalledExactlyOnceWith('SELECT 1');
  });

  it('returns 503 without exposing the database error', async () => {
    query.mockRejectedValue(new Error('Connection failed: private database details'));

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: 'Database is unavailable.' });
  });

  it('checks again on each request so recovery is reflected', async () => {
    query.mockRejectedValueOnce(new Error('Database offline'));
    query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });

    const unavailable = await request(app).get('/health');
    const recovered = await request(app).get('/health');

    expect(unavailable.status).toBe(503);
    expect(recovered.status).toBe(200);
    expect(query).toHaveBeenCalledTimes(2);
  });
});
