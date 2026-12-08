BEGIN;

WITH inserted_customers AS (
    INSERT INTO customers (full_name)
    VALUES
        ('Amina Ndlovu'),
        ('Brian Tembo'),
        ('Chipo Dube')
    RETURNING id, full_name
),
inserted_recipients AS (
    INSERT INTO recipients (customer_id, full_name)
    SELECT customers.id, recipient_data.recipient_name
    FROM inserted_customers AS customers
    JOIN (
        VALUES
            ('Amina Ndlovu', 'Tariro Moyo'),
            ('Amina Ndlovu', 'Kelvin Banda'),
            ('Brian Tembo', 'Ruth Phiri'),
            ('Chipo Dube', 'Noah Sibanda')
    ) AS recipient_data (customer_name, recipient_name)
        ON recipient_data.customer_name = customers.full_name
    RETURNING id, customer_id, full_name
),
transfer_data (
    customer_name,
    recipient_name,
    amount,
    fee,
    total,
    status,
    created_offset
) AS (
    -- Relative dates keep the time-based reporting queries useful whenever the seed runs.
    VALUES
        ('Amina Ndlovu', 'Tariro Moyo', 10.00, 2.00, 12.00, 'PENDING', INTERVAL '2 hours'),
        ('Amina Ndlovu', 'Kelvin Banda', 50.00, 2.00, 52.00, 'PAID', INTERVAL '1 day'),
        ('Amina Ndlovu', 'Tariro Moyo', 66.67, 2.00, 68.67, 'FAILED', INTERVAL '3 days'),
        ('Amina Ndlovu', 'Kelvin Banda', 100.00, 3.00, 103.00, 'CANCELLED', INTERVAL '5 days'),
        ('Amina Ndlovu', 'Tariro Moyo', 1000.00, 30.00, 1030.00, 'PAID', INTERVAL '10 days'),
        ('Amina Ndlovu', 'Kelvin Banda', 250.00, 7.50, 257.50, 'PENDING', INTERVAL '30 minutes'),
        ('Brian Tembo', 'Ruth Phiri', 75.00, 2.25, 77.25, 'PAID', INTERVAL '12 hours'),
        ('Brian Tembo', 'Ruth Phiri', 20.00, 2.00, 22.00, 'CANCELLED', INTERVAL '15 days'),
        ('Brian Tembo', 'Ruth Phiri', 300.00, 9.00, 309.00, 'PENDING', INTERVAL '4 hours'),
        ('Brian Tembo', 'Ruth Phiri', 200.00, 6.00, 206.00, 'FAILED', INTERVAL '40 days')
)
INSERT INTO transfers (
    customer_id,
    recipient_id,
    amount,
    fee,
    total,
    status,
    created_at
)
SELECT
    customers.id,
    recipients.id,
    transfer_data.amount,
    transfer_data.fee,
    transfer_data.total,
    transfer_data.status,
    CURRENT_TIMESTAMP - transfer_data.created_offset
FROM transfer_data
JOIN inserted_customers AS customers
    ON customers.full_name = transfer_data.customer_name
JOIN inserted_recipients AS recipients
    ON recipients.customer_id = customers.id
    AND recipients.full_name = transfer_data.recipient_name;

COMMIT;
