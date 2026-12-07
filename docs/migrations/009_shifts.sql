-- Shifts (Z-report close) support
CREATE TABLE IF NOT EXISTS shifts (
    id               SERIAL PRIMARY KEY,
    opened_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at        TIMESTAMPTZ,
    opened_by        INT REFERENCES users(id),
    closed_by        INT REFERENCES users(id),
    opening_cash     NUMERIC(10,2) NOT NULL DEFAULT 0,
    closing_cash     NUMERIC(10,2),
    status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    notes            TEXT,
    sales_total      NUMERIC(10,2) NOT NULL DEFAULT 0,
    cash_sales       NUMERIC(10,2) NOT NULL DEFAULT 0,
    card_sales       NUMERIC(10,2) NOT NULL DEFAULT 0,
    online_sales     NUMERIC(10,2) NOT NULL DEFAULT 0,
    refunds_total    NUMERIC(10,2) NOT NULL DEFAULT 0,
    discounts_total  NUMERIC(10,2) NOT NULL DEFAULT 0,
    orders_count     INT NOT NULL DEFAULT 0,
    cancelled_count  INT NOT NULL DEFAULT 0,
    expected_cash    NUMERIC(10,2) NOT NULL DEFAULT 0,
    variance         NUMERIC(10,2) NOT NULL DEFAULT 0,
    summary          JSONB,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shifts_closed_at ON shifts (closed_at);
