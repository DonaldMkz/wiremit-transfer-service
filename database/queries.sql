-- 1. Pending transfers older than one hour, with customer and recipient names.
SELECT
    transfers.id,
    customers.full_name AS customer_name,
    recipients.full_name AS recipient_name,
    transfers.amount,
    transfers.fee,
    transfers.total,
    transfers.created_at
FROM transfers
JOIN customers ON customers.id = transfers.customer_id
JOIN recipients ON recipients.id = transfers.recipient_id
WHERE transfers.status = 'PENDING'
    AND transfers.created_at < CURRENT_TIMESTAMP - INTERVAL '1 hour'
ORDER BY transfers.created_at ASC;

-- 2. Transfer amounts and fees per customer for the current calendar month.
-- All statuses are included because the brief does not specify a status filter.
SELECT
    customers.id AS customer_id,
    customers.full_name AS customer_name,
    SUM(transfers.amount) AS total_transfer_amount,
    SUM(transfers.fee) AS total_fees
FROM transfers
JOIN customers ON customers.id = transfers.customer_id
WHERE transfers.created_at >= DATE_TRUNC('month', CURRENT_TIMESTAMP)
    AND transfers.created_at < DATE_TRUNC('month', CURRENT_TIMESTAMP) + INTERVAL '1 month'
GROUP BY customers.id, customers.full_name
ORDER BY total_transfer_amount DESC;

-- 3. Customers who have never sent a transfer.
SELECT
    customers.id,
    customers.full_name,
    customers.created_at
FROM customers
WHERE NOT EXISTS (
    SELECT 1
    FROM transfers
    WHERE transfers.customer_id = customers.id
)
ORDER BY customers.full_name ASC;
