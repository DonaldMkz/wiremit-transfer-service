BEGIN;

CREATE TABLE customers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT customers_full_name_not_blank CHECK (BTRIM(full_name) <> '')
);

CREATE TABLE recipients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT recipients_full_name_not_blank CHECK (BTRIM(full_name) <> ''),
    CONSTRAINT recipients_customer_fk
        FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
    -- This pair lets transfers verify that a recipient belongs to the sending customer.
    CONSTRAINT recipients_id_customer_unique UNIQUE (id, customer_id)
);

CREATE TABLE transfers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    recipient_id BIGINT NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    fee NUMERIC(10, 2) NOT NULL,
    total NUMERIC(10, 2) NOT NULL,
    status VARCHAR(9) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT transfers_amount_range_check CHECK (amount BETWEEN 10.00 AND 1000.00),
    CONSTRAINT transfers_fee_range_check CHECK (fee BETWEEN 2.00 AND 30.00),
    CONSTRAINT transfers_total_check CHECK (total = amount + fee),
    CONSTRAINT transfers_status_check
        CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CANCELLED')),
    CONSTRAINT transfers_customer_fk
        FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
    CONSTRAINT transfers_recipient_customer_fk
        FOREIGN KEY (recipient_id, customer_id)
        REFERENCES recipients (id, customer_id)
        ON DELETE RESTRICT
);

CREATE INDEX idx_transfers_pending_created_at
    ON transfers (created_at)
    WHERE status = 'PENDING';

CREATE INDEX idx_transfers_created_at_customer
    ON transfers (created_at, customer_id);

CREATE INDEX idx_transfers_customer_created_at
    ON transfers (customer_id, created_at DESC);

COMMIT;
