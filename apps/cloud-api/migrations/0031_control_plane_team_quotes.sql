-- Control Plane Team RBAC, Modular Quotes, and Incident Status Overrides
-- Non-destructive additive migration for orderitup-team integration.

CREATE TABLE IF NOT EXISTS platform_team_members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'Support Engineer',
  status TEXT NOT NULL DEFAULT 'active',
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  last_active_at TEXT,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO platform_team_members (
  id, name, email, role, status, mfa_enabled, last_active_at, created_at
) VALUES (
  'usr_founder_01',
  'Founder',
  'founder@orderitup.com',
  'Founder • Superadmin',
  'active',
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS platform_quotes (
  id TEXT PRIMARY KEY,
  target_name TEXT NOT NULL,
  lead_id TEXT,
  organization_id TEXT,
  billing_cycle TEXT NOT NULL DEFAULT 'yearly',
  outlets INTEGER NOT NULL DEFAULT 1,
  discount_pct INTEGER NOT NULL DEFAULT 0,
  modules_json TEXT NOT NULL,
  monthly_total_minor INTEGER NOT NULL,
  yearly_total_minor INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_incident_overrides (
  incident_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
