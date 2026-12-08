import { pool } from '../config/database';

interface Customer {
  id: string;
  fullName: string;
}

interface Recipient extends Customer {
  customerId: string;
}

export async function getCustomersWithRecipients() {
  const [customers, recipients] = await Promise.all([
    pool.query<Customer>(
      'SELECT id, full_name AS "fullName" FROM customers ORDER BY full_name, id',
    ),
    pool.query<Recipient>(
      'SELECT id, customer_id AS "customerId", full_name AS "fullName" FROM recipients ORDER BY full_name, id',
    ),
  ]);

  return customers.rows.map((customer) => ({
    ...customer,
    recipients: recipients.rows
      .filter((recipient) => recipient.customerId === customer.id)
      .map(({ id, fullName }) => ({ id, fullName })),
  }));
}
