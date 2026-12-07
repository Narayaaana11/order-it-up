-- Migration 0029: Cloud POS Parity (Settings, Printers, Print Queue, Tax Categories, Payment Methods, WhatsApp)

CREATE TABLE IF NOT EXISTS cloud_settings (
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL DEFAULT '',
  key TEXT NOT NULL,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (organization_id, branch_id, key)
);

CREATE INDEX IF NOT EXISTS idx_cloud_settings_org ON cloud_settings(organization_id, branch_id);

CREATE TABLE IF NOT EXISTS cloud_printers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'thermal',
  connection_type TEXT NOT NULL DEFAULT 'network',
  address TEXT,
  port INTEGER DEFAULT 9100,
  paper_width INTEGER DEFAULT 80,
  is_default INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  categories_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cloud_printers_org ON cloud_printers(organization_id, branch_id);

CREATE TABLE IF NOT EXISTS cloud_print_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL DEFAULT '',
  printer_id TEXT,
  job_type TEXT NOT NULL,
  order_id TEXT,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  printed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_cloud_print_jobs_org_status ON cloud_print_jobs(organization_id, branch_id, status);

CREATE TABLE IF NOT EXISTS cloud_tax_categories (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  rate REAL NOT NULL DEFAULT 0,
  type TEXT NOT NULL DEFAULT 'percentage',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cloud_tax_categories_org ON cloud_tax_categories(organization_id);

CREATE TABLE IF NOT EXISTS cloud_payment_methods (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cloud_payment_methods_org ON cloud_payment_methods(organization_id);

CREATE TABLE IF NOT EXISTS cloud_whatsapp_messages (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT,
  direction TEXT NOT NULL DEFAULT 'outbound',
  recipient TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cloud_whatsapp_messages_org ON cloud_whatsapp_messages(organization_id, created_at);

CREATE TABLE IF NOT EXISTS cloud_whatsapp_blocklist (
  organization_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (organization_id, phone)
);
