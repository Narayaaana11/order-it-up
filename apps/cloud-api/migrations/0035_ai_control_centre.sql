-- Super Admin HQ AI Control Centre tables (HQ01-HQ24)
-- Strictly metadata and aggregated usage only; never stores restaurant conversation transcripts or customer PII.

CREATE TABLE IF NOT EXISTS ai_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100,
  status TEXT NOT NULL DEFAULT 'healthy' CHECK (status IN ('healthy', 'degraded', 'down')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO ai_providers (id, name, base_url, is_enabled, priority, status)
VALUES
  ('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 1, 10, 'healthy'),
  ('gemini', 'Google Gemini Direct', 'https://generativelanguage.googleapis.com/v1beta', 0, 20, 'healthy');

CREATE TABLE IF NOT EXISTS ai_model_configs (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES ai_providers(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role_tier TEXT NOT NULL DEFAULT 'general' CHECK (role_tier IN ('general', 'reasoning', 'fast', 'voice', 'vision')),
  fallback_model_id TEXT,
  input_cost_per_1m_usd REAL NOT NULL DEFAULT 0,
  output_cost_per_1m_usd REAL NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  version_tag TEXT NOT NULL DEFAULT 'v1',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider_id, model_id)
);

INSERT OR IGNORE INTO ai_model_configs (id, provider_id, model_id, display_name, role_tier, fallback_model_id, is_enabled, version_tag)
VALUES
  ('or-llama-70b', 'openrouter', 'meta-llama/llama-3.3-70b-instruct:free', 'Llama 3.3 70B Instruct (Free)', 'general', 'google/gemini-2.0-flash-exp:free', 1, 'v1'),
  ('or-gemini-flash', 'openrouter', 'google/gemini-2.0-flash-exp:free', 'Gemini 2.0 Flash (Free)', 'fast', 'meta-llama/llama-3.1-8b-instruct:free', 1, 'v1');

CREATE TABLE IF NOT EXISTS ai_usage_daily (
  id TEXT PRIMARY KEY,
  usage_date TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  model_id TEXT NOT NULL,
  requests_count INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd_micros INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(usage_date, organization_id, feature_key, model_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_daily_org ON ai_usage_daily(organization_id, usage_date);

CREATE TABLE IF NOT EXISTS ai_request_telemetry (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ok', 'fallback', 'error')),
  error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_telemetry_created ON ai_request_telemetry(created_at, status);
