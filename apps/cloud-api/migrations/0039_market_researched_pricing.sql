-- D1 Migration 0039: Apply market-researched India pricing & WhatsApp/AI cap descriptions
-- Aligns saas_plans, saas_feature_catalog, and seeded test subscriptions with shared/feature-catalog.ts.

UPDATE saas_plans
SET
  monthly_price_minor = 49900,
  yearly_price_minor  = 499000,
  updated_at          = datetime('now')
WHERE code = 'starter';

UPDATE saas_plans
SET
  monthly_price_minor = 149900,
  yearly_price_minor  = 1499000,
  updated_at          = datetime('now')
WHERE code = 'pro';

UPDATE saas_plans
SET
  monthly_price_minor = 349900,
  yearly_price_minor  = 3499000,
  updated_at          = datetime('now')
WHERE code = 'enterprise';

UPDATE saas_feature_catalog SET monthly_price_minor = 19900, yearly_price_minor = 199000, updated_at = datetime('now') WHERE key = 'multiTerminal';
UPDATE saas_feature_catalog SET monthly_price_minor = 99900, yearly_price_minor = 999000, updated_at = datetime('now') WHERE key = 'multiOutlet';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, updated_at = datetime('now') WHERE key = 'kdsStations';
UPDATE saas_feature_catalog SET monthly_price_minor = 19900, yearly_price_minor = 199000, updated_at = datetime('now') WHERE key = 'waiterApp';
UPDATE saas_feature_catalog SET monthly_price_minor = 19900, yearly_price_minor = 199000, updated_at = datetime('now') WHERE key = 'tablesReservations';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, updated_at = datetime('now') WHERE key = 'qrOrdering';
UPDATE saas_feature_catalog SET monthly_price_minor = 9900,  yearly_price_minor = 99000,  updated_at = datetime('now') WHERE key = 'customerDisplay';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, updated_at = datetime('now') WHERE key = 'merchantUpi';
UPDATE saas_feature_catalog SET monthly_price_minor = 49900, yearly_price_minor = 499000, description = 'Natural-language AI assistant for sales insights, forecasting, and ops (capped queries/mo).', updated_at = datetime('now') WHERE key = 'aiCopilot';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, description = 'Send digital bills via WhatsApp (includes 500 utility msgs/mo on add-on, 1,000 on Pro, 2,000 on Enterprise).', updated_at = datetime('now') WHERE key = 'whatsappReceipts';
UPDATE saas_feature_catalog SET monthly_price_minor = 59900, yearly_price_minor = 599000, updated_at = datetime('now') WHERE key = 'onlineAggregators';
UPDATE saas_feature_catalog SET monthly_price_minor = 19900, yearly_price_minor = 199000, updated_at = datetime('now') WHERE key = 'deliveryDispatch';
UPDATE saas_feature_catalog SET monthly_price_minor = 39900, yearly_price_minor = 399000, updated_at = datetime('now') WHERE key = 'inventoryTracking';
UPDATE saas_feature_catalog SET monthly_price_minor = 39900, yearly_price_minor = 399000, updated_at = datetime('now') WHERE key = 'advancedReports';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, updated_at = datetime('now') WHERE key = 'loyaltyGiftCards';
UPDATE saas_feature_catalog SET monthly_price_minor = 24900, yearly_price_minor = 249000, updated_at = datetime('now') WHERE key = 'cloudSync';

UPDATE organization_subscriptions SET amount_minor = 49900,  updated_at = datetime('now') WHERE id = 'sub-basic-001' AND plan_code = 'starter';
UPDATE organization_subscriptions SET amount_minor = 149900, updated_at = datetime('now') WHERE id = 'sub-pro-001' AND plan_code = 'pro';
UPDATE organization_subscriptions SET amount_minor = 349900, updated_at = datetime('now') WHERE id = 'sub-enterprise-001' AND plan_code = 'enterprise';
