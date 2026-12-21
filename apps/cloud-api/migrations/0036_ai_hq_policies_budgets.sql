-- Super Admin HQ AI Prompt Policies, Tenant Budget Caps, and Global Announcements (HQ11, HQ16, HQ18-HQ20, HQ22)

CREATE TABLE IF NOT EXISTS ai_prompt_templates (
  id TEXT PRIMARY KEY,
  feature_key TEXT NOT NULL,
  version_tag TEXT NOT NULL DEFAULT 'v1',
  system_instruction TEXT NOT NULL,
  safety_policy TEXT NOT NULL DEFAULT 'strict_no_pii',
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(feature_key, version_tag)
);

CREATE TABLE IF NOT EXISTS ai_tenant_budgets (
  organization_id TEXT PRIMARY KEY,
  monthly_token_limit INTEGER NOT NULL DEFAULT 1000000,
  monthly_budget_usd_micros INTEGER NOT NULL DEFAULT 10000000,
  hard_cap_enabled INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
