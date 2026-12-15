-- Persistent idempotency store for POS/Cloud order creation (Idempotency-Key header / idempotency_key).
-- Prevents duplicate orders on network retries and detects conflicting payload reuse (HTTP 409).
CREATE TABLE IF NOT EXISTS order_idempotency (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  idempotency_key_hash TEXT NOT NULL CHECK (length(idempotency_key_hash) = 64),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  order_id TEXT NOT NULL REFERENCES synced_orders(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, branch_id, idempotency_key_hash)
);

CREATE INDEX IF NOT EXISTS idx_order_idempotency_order_id
  ON order_idempotency(order_id);
