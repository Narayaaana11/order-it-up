-- D1 Migration 0028: Hot/Cold Tiered Storage Summary & Archive Manifest Tables

-- 1. Pre-aggregated daily sales per branch (permanent in D1, <5 MB for years of data)
CREATE TABLE IF NOT EXISTS daily_branch_sales (
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    business_date TEXT NOT NULL, -- YYYY-MM-DD in organization timezone
    order_count INTEGER NOT NULL DEFAULT 0,
    total_sales REAL NOT NULL DEFAULT 0,
    subtotal_total REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    discount_total REAL NOT NULL DEFAULT 0,
    cash_sales REAL NOT NULL DEFAULT 0,
    card_sales REAL NOT NULL DEFAULT 0,
    upi_sales REAL NOT NULL DEFAULT 0,
    other_sales REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (organization_id, branch_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_branch_sales_org_date
    ON daily_branch_sales(organization_id, business_date);

-- 2. Pre-aggregated daily item velocity per branch
CREATE TABLE IF NOT EXISTS daily_item_sales (
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    business_date TEXT NOT NULL, -- YYYY-MM-DD
    product_id TEXT,
    product_name TEXT NOT NULL,
    quantity_sold REAL NOT NULL DEFAULT 0,
    total_revenue REAL NOT NULL DEFAULT 0,
    order_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (organization_id, branch_id, business_date, product_name)
);

CREATE INDEX IF NOT EXISTS idx_daily_item_sales_org_date
    ON daily_item_sales(organization_id, business_date);

-- 3. Cold archive manifest tracking R2 .ndjson.gz objects per branch/month
CREATE TABLE IF NOT EXISTS archive_manifests (
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    archive_month TEXT NOT NULL, -- YYYY-MM
    r2_key TEXT NOT NULL,
    order_count INTEGER NOT NULL DEFAULT 0,
    item_count INTEGER NOT NULL DEFAULT 0,
    byte_size INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT NOT NULL,
    PRIMARY KEY (organization_id, branch_id, archive_month)
);
