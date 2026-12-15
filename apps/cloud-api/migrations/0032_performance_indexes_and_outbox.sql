-- =============================================================================
-- Migration 0032: Performance Indexes & Background Jobs Outbox
-- =============================================================================
-- Safe, additive-only migration targeting observed slow queries:
-- 1. Dashboard reports & topProducts aggregations
-- 2. KDS kitchen orders & ticket lookups
-- 3. Per-request token revocation checks
-- 4. Reliable asynchronous background job outbox (WhatsApp, receipts, rollups)

-- Covering index for topProducts and KDS order-item hydration
CREATE INDEX IF NOT EXISTS idx_order_items_order_product
  ON synced_order_items(order_id, product_name, quantity, subtotal);

-- Composite index for dashboard reports (filter by org, date range, status, branch)
CREATE INDEX IF NOT EXISTS idx_synced_orders_org_ordered_status
  ON synced_orders(organization_id, ordered_at, status, branch_id);

-- Composite index for KDS /api/kitchen/orders query
CREATE INDEX IF NOT EXISTS idx_synced_orders_org_kitchen_ordered
  ON synced_orders(organization_id, branch_id, kitchen_status, ordered_at);

-- Composite index for kitchen tickets per org/branch/status
CREATE INDEX IF NOT EXISTS idx_kitchen_tickets_org_branch_status
  ON kitchen_tickets(organization_id, branch_id, status, created_at);

-- Covering index for per-request token revocation check
CREATE INDEX IF NOT EXISTS idx_cloud_token_revocations_hash_exp
  ON cloud_token_revocations(token_hash, expires_at);

-- Composite index for customer_payments range aggregations in financial-summary / daily-stats
CREATE INDEX IF NOT EXISTS idx_customer_payments_org_branch_created_status
  ON customer_payments(organization_id, branch_id, created_at, status);

-- Idempotent background job outbox with retry & dead-letter tracking
CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT,
  job_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | processing | completed | dead_letter
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  next_retry_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_background_jobs_idempotency
  ON background_jobs(job_type, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_background_jobs_status_retry
  ON background_jobs(status, next_retry_at, created_at);
