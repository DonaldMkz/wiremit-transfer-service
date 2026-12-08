import Decimal from 'decimal.js';

import { pool } from '../config/database';
import type { CreateTransferInput } from '../validators/create-transfer';
import type { TransferStatus } from '../validators/transfer-status';
import { calculateFee } from './fee-calculator';

export class InvalidTransferError extends Error {}

interface Transfer {
  id: string;
  customerId: string;
  recipientId: string;
  amount: string;
  fee: string;
  total: string;
  status: TransferStatus;
  createdAt: Date;
}

type CancelTransferResult =
  { outcome: 'cancelled'; transfer: Transfer } | { outcome: 'not_found' } | { outcome: 'conflict' };

export async function createTransfer(input: CreateTransferInput): Promise<Transfer> {
  let fee: Decimal;

  try {
    fee = calculateFee(input.amount);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) {
      throw new InvalidTransferError(error.message);
    }
    throw error;
  }

  const customer = await pool.query('SELECT id FROM customers WHERE id = $1', [input.customerId]);

  if (customer.rowCount === 0) {
    throw new InvalidTransferError('Customer does not exist.');
  }

  const amount = new Decimal(input.amount);

  // Check ownership in the insert itself, so a separate check cannot become stale.
  const result = await pool.query<Transfer>(
    `INSERT INTO transfers (customer_id, recipient_id, amount, fee, total, status)
     SELECT customer_id, id, $3, $4, $5, 'PENDING'
     FROM recipients
     WHERE id = $2 AND customer_id = $1
     RETURNING id, customer_id AS "customerId", recipient_id AS "recipientId",
               amount, fee, total, status, created_at AS "createdAt"`,
    [
      input.customerId,
      input.recipientId,
      amount.toFixed(2),
      fee.toFixed(2),
      amount.plus(fee).toFixed(2),
    ],
  );

  const transfer = result.rows[0];

  if (!transfer) {
    throw new InvalidTransferError('Recipient does not exist or does not belong to this customer.');
  }

  return transfer;
}

export async function getTransfer(id: string): Promise<Transfer | undefined> {
  const result = await pool.query<Transfer>(
    `SELECT id, customer_id AS "customerId", recipient_id AS "recipientId",
            amount, fee, total, status, created_at AS "createdAt"
     FROM transfers
     WHERE id = $1`,
    [id],
  );

  return result.rows[0];
}

export async function getCustomerTransfers(
  customerId: string,
  status?: TransferStatus,
): Promise<Transfer[] | undefined> {
  const customer = await pool.query('SELECT id FROM customers WHERE id = $1', [customerId]);

  if (customer.rowCount === 0) {
    return undefined;
  }

  const result = await pool.query<Transfer>(
    `SELECT id, customer_id AS "customerId", recipient_id AS "recipientId",
            amount, fee, total, status, created_at AS "createdAt"
     FROM transfers
     WHERE customer_id = $1 AND ($2::varchar IS NULL OR status = $2)
     ORDER BY created_at DESC, id DESC`,
    [customerId, status ?? null],
  );

  return result.rows;
}

export async function cancelTransfer(id: string): Promise<CancelTransferResult> {
  // PostgreSQL checks the status as part of the update, so only one cancellation can succeed.
  const result = await pool.query<Transfer>(
    `UPDATE transfers
     SET status = 'CANCELLED'
     WHERE id = $1 AND status = 'PENDING'
     RETURNING id, customer_id AS "customerId", recipient_id AS "recipientId",
               amount, fee, total, status, created_at AS "createdAt"`,
    [id],
  );

  const transfer = result.rows[0];

  if (transfer) {
    return { outcome: 'cancelled', transfer };
  }

  // A failed update can mean either a missing transfer or a status that cannot be cancelled.
  const existing = await getTransfer(id);
  return { outcome: existing ? 'conflict' : 'not_found' };
}
