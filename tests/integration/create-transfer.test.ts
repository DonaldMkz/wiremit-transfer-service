import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { Express } from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDatabaseUrl)('POST /transfers (PostgreSQL)', () => {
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
});
