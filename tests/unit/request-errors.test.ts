import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

// Failed queries are simulated here; successful SQL is covered by the PostgreSQL tests.
vi.mock('../../src/config/database', () => ({ pool: { query } }));

import { app } from '../../src/app';

const validTransfer = { customerId: '1', recipientId: '1', amount: '100.00' };

describe('API request errors', () => {
  beforeEach(() => {
    query.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns JSON for an unknown route without querying the database', async () => {
    const response = await request(app).get('/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({ error: 'Route not found.' });
    expect(query).not.toHaveBeenCalled();
  });

  it('serves the browser workspace and its assets without querying the database', async () => {
    const page = await request(app).get('/');
    expect(page.status).toBe(200);
    expect(page.type).toBe('text/html');
    expect(page.text).toContain('id="transfer-form"');
    expect((await request(app).get('/app.js')).status).toBe(200);
    expect((await request(app).get('/styles.css')).status).toBe(200);
    expect(query).not.toHaveBeenCalled();
  });

  it.each(['{"customerId":', 'null', '42'])(
    'rejects malformed or non-object JSON %s before querying the database',
    async (body) => {
      const response = await request(app)
        .post('/transfers')
        .set('Content-Type', 'application/json')
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'Invalid JSON request body.' });
      expect(query).not.toHaveBeenCalled();
    },
  );

  it('rejects a request body over the 10kb limit before querying the database', async () => {
    const response = await request(app)
      .post('/transfers')
      .send({ ...validTransfer, padding: 'x'.repeat(11000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: 'Request body is too large.' });
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects a missing request body', async () => {
    const response = await request(app).post('/transfers');

    expect(response.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects a JSON array instead of a transfer object', async () => {
    const response = await request(app).post('/transfers').send([validTransfer]);

    expect(response.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects a body sent as plain text', async () => {
    const response = await request(app)
      .post('/transfers')
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify(validTransfer));

    expect(response.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it.each(['customerId', 'recipientId', 'amount'] as const)(
    'rejects a transfer missing %s before querying the database',
    async (field) => {
      const body: Partial<typeof validTransfer> = { ...validTransfer };
      delete body[field];

      const response = await request(app).post('/transfers').send(body);

      expect(response.status).toBe(400);
      expect(response.body.error).toEqual(expect.any(String));
      expect(query).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['creation', 'post', '/transfers'],
    ['retrieval', 'get', '/transfers/1'],
    ['cancellation', 'patch', '/transfers/1/cancel'],
    ['history', 'get', '/customers/1/transfers'],
  ] as const)(
    'returns a safe 500 when the first query fails during %s',
    async (_label, method, path) => {
      query.mockRejectedValue(new Error('private-db: password=example; SELECT * FROM transfers'));

      const pending = request(app)[method](path);
      const response = await (method === 'post' ? pending.send(validTransfer) : pending);

      expect(response.status).toBe(500);
      expect(response.type).toBe('application/json');
      expect(response.body).toEqual({ error: 'Internal server error.' });
      expect(query).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['inserting the transfer', 'post', '/transfers', 1],
    ['loading customer history', 'get', '/customers/1/transfers', 1],
    ['looking up an unsuccessful cancellation', 'patch', '/transfers/1/cancel', 0],
  ] as const)(
    'returns a safe 500 if the later query fails while %s',
    async (_label, method, path, rowCount) => {
      query.mockResolvedValueOnce({ rowCount, rows: rowCount ? [{ id: '1' }] : [] });
      query.mockRejectedValueOnce(new Error('private-db: internal query failed'));

      const pending = request(app)[method](path);
      const response = await (method === 'post' ? pending.send(validTransfer) : pending);

      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: 'Internal server error.' });
      expect(query).toHaveBeenCalledTimes(2);
    },
  );
});
