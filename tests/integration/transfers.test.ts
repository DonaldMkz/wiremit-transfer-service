import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { Express } from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDatabaseUrl)('API (PostgreSQL)', () => {
  const schema = `wiremit_test_${randomUUID().replaceAll('-', '')}`;
  let app: Express;
  let pool: Pool | undefined;
  let schemaCreated = false;
  let customerId: string;
  let recipientId: string;
  let otherCustomerId: string;

  beforeAll(async () => {
    const url = new URL(testDatabaseUrl!);
    if (url.pathname !== '/wiremit_test') {
      throw new Error('TEST_DATABASE_URL must point to a database named wiremit_test.');
    }

    // Each run gets its own schema; existing tables and data are left alone.
    url.searchParams.set('options', `-c search_path=${schema}`);
    vi.stubEnv('DATABASE_URL', url.toString());
    ({ pool } = await import('../../src/config/database.js'));
    await pool.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    await pool.query(await readFile('database/schema.sql', 'utf8'));
    ({ app } = await import('../../src/app.js'));
  });

  afterAll(async () => {
    try {
      if (schemaCreated) await pool?.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await pool?.end();
      vi.unstubAllEnvs();
    }
  });

  beforeEach(async () => {
    const customers = await pool!.query<{ id: string }>(
      "INSERT INTO customers (full_name) VALUES ('Test Sender'), ('Other Sender') RETURNING id",
    );
    customerId = customers.rows[0]!.id;
    otherCustomerId = customers.rows[1]!.id;
    const recipients = await pool!.query<{ id: string }>(
      "INSERT INTO recipients (customer_id, full_name) VALUES ($1, 'Test Recipient') RETURNING id",
      [customerId],
    );
    recipientId = recipients.rows[0]!.id;
  });

  it('reports a healthy connection to the real test database', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('lists customer names with only their own saved recipients for the browser', async () => {
    const response = await request(app).get('/customers');

    expect(response.status).toBe(200);
    expect(response.body.find((customer: { id: string }) => customer.id === customerId)).toEqual({
      id: customerId,
      fullName: 'Test Sender',
      recipients: [{ id: recipientId, fullName: 'Test Recipient' }],
    });
    expect(
      response.body.find((customer: { id: string }) => customer.id === otherCustomerId),
    ).toEqual({
      id: otherCustomerId,
      fullName: 'Other Sender',
      recipients: [],
    });
  });

  it('reflects creation and cancellation in retrieval and filtered history', async () => {
    const created = await request(app)
      .post('/transfers')
      .send({ customerId, recipientId, amount: '100.50' });
    expect(created.status).toBe(201);

    const pending = await request(app)
      .get(`/customers/${customerId}/transfers`)
      .query({ status: 'PENDING' });
    expect(pending.status).toBe(200);
    expect(pending.body).toEqual([created.body]);

    const cancelled = await request(app).patch(`/transfers/${created.body.id}/cancel`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toEqual({ ...created.body, status: 'CANCELLED' });

    const retrieved = await request(app).get(`/transfers/${created.body.id}`);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body).toEqual(cancelled.body);

    const remaining = await request(app)
      .get(`/customers/${customerId}/transfers`)
      .query({ status: 'PENDING' });
    expect(remaining.status).toBe(200);
    expect(remaining.body).toEqual([]);

    const history = await request(app)
      .get(`/customers/${customerId}/transfers`)
      .query({ status: 'CANCELLED' });
    expect(history.status).toBe(200);
    expect(history.body).toEqual([cancelled.body]);
  });

  it.each([0, 1.5, '9223372036854775808', '1 OR 1=1'])(
    'rejects invalid recipient ID %s without saving a transfer',
    async (invalidId) => {
      const response = await request(app).post('/transfers').send({
        customerId,
        recipientId: invalidId,
        amount: '100.00',
      });

      expect(response.status).toBe(400);
      const saved = await pool!.query('SELECT id FROM transfers WHERE customer_id = $1', [
        customerId,
      ]);
      expect(saved.rowCount).toBe(0);
    },
  );

  it.each([
    ['10.00', '2.00', '12.00'],
    ['50.00', '2.00', '52.00'],
    ['66.67', '2.00', '68.67'],
    ['100.00', '3.00', '103.00'],
    ['1000.00', '30.00', '1030.00'],
    ['100.50', '3.02', '103.52'],
  ])('creates and saves a USD %s transfer', async (amount, fee, total) => {
    const response = await request(app)
      .post('/transfers')
      .send({ customerId, recipientId, amount });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String),
      customerId,
      recipientId,
      amount,
      fee,
      total,
      status: 'PENDING',
      createdAt: expect.any(String),
    });
    const saved = await pool!.query(
      'SELECT amount, fee, total, status FROM transfers WHERE id = $1',
      [response.body.id],
    );
    expect(saved.rows).toEqual([{ amount, fee, total, status: 'PENDING' }]);
  });

  it('accepts safe numeric IDs and a numeric amount', async () => {
    const response = await request(app)
      .post('/transfers')
      .send({
        customerId: Number(customerId),
        recipientId: Number(recipientId),
        amount: 100,
      });
    expect(response.status).toBe(201);
    expect(response.body.total).toBe('103.00');
  });

  it.each([undefined, null, true, {}, 9.99, 1000.01, 10.001, '', 'NaN', '1e2', '10.001'])(
    'rejects invalid amount %j without saving a transfer',
    async (amount) => {
      const response = await request(app)
        .post('/transfers')
        .send({ customerId, recipientId, amount });
      expect(response.status).toBe(400);
      expect(response.body.error).toEqual(expect.any(String));
      const saved = await pool!.query('SELECT id FROM transfers WHERE customer_id = $1', [
        customerId,
      ]);
      expect(saved.rowCount).toBe(0);
    },
  );

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '9223372036854775808', '1 OR 1=1'])(
    'rejects invalid customer ID %s',
    async (invalidId) => {
      const response = await request(app)
        .post('/transfers')
        .send({ customerId: invalidId, recipientId, amount: 100 });
      expect(response.status).toBe(400);
    },
  );

  it('rejects a nonexistent customer', async () => {
    const response = await request(app)
      .post('/transfers')
      .send({ customerId: '9223372036854775807', recipientId, amount: 100 });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Customer does not exist.');
  });

  it.each(['missing', 'wrong owner'])('rejects a recipient with %s', async (scenario) => {
    const response = await request(app)
      .post('/transfers')
      .send({
        customerId: scenario === 'wrong owner' ? otherCustomerId : customerId,
        recipientId: scenario === 'missing' ? '9223372036854775807' : recipientId,
        amount: 100,
      });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(
      'Recipient does not exist or does not belong to this customer.',
    );
    const saved = await pool!.query('SELECT id FROM transfers WHERE customer_id IN ($1, $2)', [
      customerId,
      otherCustomerId,
    ]);
    expect(saved.rowCount).toBe(0);
  });

  it('rejects client-supplied fees and status', async () => {
    const response = await request(app)
      .post('/transfers')
      .send({ customerId, recipientId, amount: 100, fee: 0, status: 'PAID' });
    expect(response.status).toBe(400);
  });

  describe('GET /customers/:id/transfers', () => {
    let history: Array<{ id: string; status: string }>;

    beforeEach(async () => {
      // Insert out of date order, including a tie, so the history order is tested explicitly.
      const result = await pool!.query<{ id: string; status: string }>(
        `INSERT INTO transfers (customer_id, recipient_id, amount, fee, total, status, created_at)
         SELECT $1, $2, 100.00, 3.00, 103.00, status, created_at
         FROM (VALUES
           ('PENDING', TIMESTAMPTZ '2026-01-01 12:00:00+00'),
           ('PAID', TIMESTAMPTZ '2026-01-03 12:00:00+00'),
           ('FAILED', TIMESTAMPTZ '2026-01-02 12:00:00+00'),
           ('CANCELLED', TIMESTAMPTZ '2026-01-02 12:00:00+00')
         ) AS fixtures (status, created_at)
         RETURNING id, status`,
        [customerId, recipientId],
      );
      history = result.rows;
    });

    it('returns complete transfer details newest first, with IDs breaking timestamp ties', async () => {
      const response = await request(app).get(`/customers/${customerId}/transfers`);

      expect(response.status).toBe(200);
      expect(response.body.map((transfer: { id: string }) => transfer.id)).toEqual([
        history[1]!.id,
        history[3]!.id,
        history[2]!.id,
        history[0]!.id,
      ]);
      expect(response.body[0]).toEqual({
        id: history[1]!.id,
        customerId,
        recipientId,
        amount: '100.00',
        fee: '3.00',
        total: '103.00',
        status: 'PAID',
        createdAt: '2026-01-03T12:00:00.000Z',
      });
    });

    it.each(['PENDING', 'PAID', 'FAILED', 'CANCELLED'])(
      'filters history by %s status',
      async (status) => {
        const response = await request(app)
          .get(`/customers/${customerId}/transfers`)
          .query({ status });

        expect(response.status).toBe(200);
        expect(response.body).toHaveLength(1);
        expect(response.body[0].id).toBe(
          history.find((transfer) => transfer.status === status)!.id,
        );
        expect(response.body[0].status).toBe(status);
      },
    );

    it.each([undefined, 'PENDING'])(
      'returns an empty array for a customer with no transfers (status %s)',
      async (status) => {
        const response = await request(app)
          .get(`/customers/${otherCustomerId}/transfers`)
          .query(status ? { status } : {});

        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
      },
    );

    it('returns an empty array when none of the customer transfers match the filter', async () => {
      await pool!.query("UPDATE transfers SET status = 'PAID' WHERE customer_id = $1", [
        customerId,
      ]);

      const response = await request(app)
        .get(`/customers/${customerId}/transfers`)
        .query({ status: 'PENDING' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });

    it('keeps another customer transfers out of both full and filtered history', async () => {
      const recipient = await pool!.query<{ id: string }>(
        "INSERT INTO recipients (customer_id, full_name) VALUES ($1, 'Other Recipient') RETURNING id",
        [otherCustomerId],
      );
      const other = await request(app).post('/transfers').send({
        customerId: otherCustomerId,
        recipientId: recipient.rows[0]!.id,
        amount: '50.00',
      });
      expect(other.status).toBe(201);

      const full = await request(app).get(`/customers/${customerId}/transfers`);
      const filtered = await request(app)
        .get(`/customers/${customerId}/transfers`)
        .query({ status: 'PENDING' });

      expect(full.status).toBe(200);
      expect(full.body).toHaveLength(4);
      expect(
        full.body.every((transfer: { customerId: string }) => transfer.customerId === customerId),
      ).toBe(true);
      expect(filtered.status).toBe(200);
      expect(filtered.body).toHaveLength(1);
      expect(filtered.body[0].id).toBe(history[0]!.id);
    });

    it('returns 404 for a nonexistent customer', async () => {
      const response = await request(app).get('/customers/8000000000000000000/transfers');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'Customer not found.' });
    });

    it.each(['0', '-1', '1.5', 'abc', '1e2', '01', '9223372036854775808', '1 OR 1=1'])(
      'rejects invalid customer ID %s',
      async (id) => {
        const response = await request(app).get(`/customers/${encodeURIComponent(id)}/transfers`);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
          error: 'Customer ID must be a positive integer within the BIGINT range.',
        });
      },
    );

    it.each(['paid', '', 'UNKNOWN', 'PENDING,PAID', "PENDING' OR '1'='1"])(
      'rejects invalid status %s',
      async (status) => {
        const response = await request(app)
          .get(`/customers/${customerId}/transfers`)
          .query({ status });

        expect(response.status).toBe(400);
        expect(response.body.error).toEqual(expect.any(String));
      },
    );

    it('rejects repeated status parameters', async () => {
      const response = await request(app).get(
        `/customers/${customerId}/transfers?status=PENDING&status=PAID`,
      );

      expect(response.status).toBe(400);
    });

    it('rejects unsupported query parameters', async () => {
      const response = await request(app)
        .get(`/customers/${customerId}/transfers`)
        .query({ unexpected: 'value' });

      expect(response.status).toBe(400);
    });
  });

  describe('PATCH /transfers/:id/cancel', () => {
    it('cancels a pending transfer and preserves its other details', async () => {
      const created = await request(app)
        .post('/transfers')
        .send({ customerId, recipientId, amount: '100.50' });
      expect(created.status).toBe(201);

      const response = await request(app).patch(`/transfers/${created.body.id}/cancel`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...created.body, status: 'CANCELLED' });
      const saved = await request(app).get(`/transfers/${created.body.id}`);
      expect(saved.status).toBe(200);
      expect(saved.body).toEqual(response.body);
    });

    it.each(['PAID', 'FAILED', 'CANCELLED'])(
      'rejects cancellation of a %s transfer without changing it',
      async (status) => {
        const created = await request(app)
          .post('/transfers')
          .send({ customerId, recipientId, amount: '50.00' });
        expect(created.status).toBe(201);
        await pool!.query('UPDATE transfers SET status = $1 WHERE id = $2', [
          status,
          created.body.id,
        ]);

        const response = await request(app).patch(`/transfers/${created.body.id}/cancel`);

        expect(response.status).toBe(409);
        expect(response.body).toEqual({ error: 'Only pending transfers can be cancelled.' });
        const saved = await request(app).get(`/transfers/${created.body.id}`);
        expect(saved.body).toEqual({ ...created.body, status });
      },
    );

    it('returns 409 when the same transfer is cancelled twice', async () => {
      const created = await request(app)
        .post('/transfers')
        .send({ customerId, recipientId, amount: '10.00' });
      expect(created.status).toBe(201);

      const first = await request(app).patch(`/transfers/${created.body.id}/cancel`);
      const second = await request(app).patch(`/transfers/${created.body.id}/cancel`);

      expect(first.status).toBe(200);
      expect(second.status).toBe(409);
    });

    it('allows only one of two concurrent cancellation requests to succeed', async () => {
      const created = await request(app)
        .post('/transfers')
        .send({ customerId, recipientId, amount: '100.00' });
      expect(created.status).toBe(201);

      const responses = await Promise.all([
        request(app).patch(`/transfers/${created.body.id}/cancel`),
        request(app).patch(`/transfers/${created.body.id}/cancel`),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const saved = await request(app).get(`/transfers/${created.body.id}`);
      expect(saved.body).toEqual({ ...created.body, status: 'CANCELLED' });
    });

    it('returns 404 for a valid ID with no matching transfer', async () => {
      const response = await request(app).patch('/transfers/8000000000000000000/cancel');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'Transfer not found.' });
    });

    it.each(['0', '-1', '1.5', 'abc', '1e2', '01', '9223372036854775808', '1 OR 1=1'])(
      'rejects invalid transfer ID %s',
      async (id) => {
        const response = await request(app).patch(`/transfers/${encodeURIComponent(id)}/cancel`);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
          error: 'Transfer ID must be a positive integer within the BIGINT range.',
        });
      },
    );
  });

  describe('GET /transfers/:id', () => {
    it('returns the same transfer details that were saved during creation', async () => {
      const created = await request(app)
        .post('/transfers')
        .send({ customerId, recipientId, amount: '100.50' });
      expect(created.status).toBe(201);

      const response = await request(app).get(`/transfers/${created.body.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(created.body);
    });

    it('returns 404 for a valid ID with no matching transfer', async () => {
      const response = await request(app).get('/transfers/8000000000000000000');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'Transfer not found.' });
    });

    it.each(['0', '-1', '1.5', 'abc', '1e2', '01', '9223372036854775808', '1 OR 1=1'])(
      'rejects invalid transfer ID %s',
      async (id) => {
        const response = await request(app).get(`/transfers/${encodeURIComponent(id)}`);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
          error: 'Transfer ID must be a positive integer within the BIGINT range.',
        });
      },
    );

    it.each(['PENDING', 'PAID', 'FAILED', 'CANCELLED'])(
      'retrieves a transfer with %s status',
      async (status) => {
        const created = await request(app)
          .post('/transfers')
          .send({ customerId, recipientId, amount: '50.00' });
        expect(created.status).toBe(201);
        await pool!.query('UPDATE transfers SET status = $1 WHERE id = $2', [
          status,
          created.body.id,
        ]);

        const response = await request(app).get(`/transfers/${created.body.id}`);

        expect(response.status).toBe(200);
        expect(response.body.status).toBe(status);
      },
    );

    it.each(['9007199254740993', '9223372036854775807'])(
      'preserves large transfer ID %s without rounding',
      async (id) => {
        const created = await request(app)
          .post('/transfers')
          .send({ customerId, recipientId, amount: '10.00' });
        expect(created.status).toBe(201);
        // Explicit fixture IDs let us test BIGINT boundaries without advancing the sequence.
        await pool!.query(
          `INSERT INTO transfers (id, customer_id, recipient_id, amount, fee, total, status, created_at)
           OVERRIDING SYSTEM VALUE
           SELECT $1, customer_id, recipient_id, amount, fee, total, status, created_at
           FROM transfers WHERE id = $2`,
          [id, created.body.id],
        );

        const response = await request(app).get(`/transfers/${id}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ ...created.body, id });
      },
    );
  });
});
