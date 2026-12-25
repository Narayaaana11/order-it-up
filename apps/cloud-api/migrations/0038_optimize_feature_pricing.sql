-- D1 Migration 0038: Optimize India-first modular feature & plan pricing
-- Aligns saas_plans and saas_feature_catalog with shared/feature-catalog.ts.

UPDATE saas_plans
SET
  monthly_price_minor = 39900,
  yearly_price_minor  = 399000,
  updated_at          = datetime('now')
WHERE code = 'starter';

UPDATE saas_plans
SET
  monthly_price_minor = 129900,
  yearly_price_minor  = 1299000,
  updated_at          = datetime('now')
WHERE code = 'pro';

UPDATE saas_plans
SET
  monthly_price_minor = 299900,
  yearly_price_minor  = 2999000,
  updated_at          = datetime('now')
WHERE code = 'enterprise';

UPDATE saas_feature_catalog SET monthly_price_minor = 14900, yearly_price_minor = 149000, updated_at = datetime('now') WHERE key = 'multiTerminal';
UPDATE saas_feature_catalog SET monthly_price_minor = 79900, yearly_price_minor = 799000, updated_at = datetime('now') WHERE key = 'multiOutlet';
UPDATE saas_feature_catalog SET monthly_price_minor = 24900, yearly_price_minor = 249000, updated_at = datetime('now') WHERE key = 'kdsStations';
UPDATE saas_feature_catalog SET monthly_price_minor = 14900, yearly_price_minor = 149000, updated_at = datetime('now') WHERE key = 'waiterApp';
UPDATE saas_feature_catalog SET monthly_price_minor = 14900, yearly_price_minor = 149000, updated_at = datetime('now') WHERE key = 'tablesReservations';
UPDATE saas_feature_catalog SET monthly_price_minor = 24900, yearly_price_minor = 249000, updated_at = datetime('now') WHERE key = 'qrOrdering';
UPDATE saas_feature_catalog SET monthly_price_minor = 9900,  yearly_price_minor = 99000,  updated_at = datetime('now') WHERE key = 'customerDisplay';
UPDATE saas_feature_catalog SET monthly_price_minor = 24900, yearly_price_minor = 249000, updated_at = datetime('now') WHERE key = 'merchantUpi';
UPDATE saas_feature_catalog SET monthly_price_minor = 39900, yearly_price_minor = 399000, updated_at = datetime('now') WHERE key = 'aiCopilot';
UPDATE saas_feature_catalog SET monthly_price_minor = 19900, yearly_price_minor = 199000, updated_at = datetime('now') WHERE key = 'whatsappReceipts';
UPDATE saas_feature_catalog SET monthly_price_minor = 39900, yearly_price_minor = 399000, updated_at = datetime('now') WHERE key = 'onlineAggregators';
UPDATE saas_feature_catalog SET monthly_price_minor = 14900, yearly_price_minor = 149000, updated_at = datetime('now') WHERE key = 'deliveryDispatch';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, updated_at = datetime('now') WHERE key = 'inventoryTracking';
UPDATE saas_feature_catalog SET monthly_price_minor = 29900, yearly_price_minor = 299000, updated_at = datetime('now') WHERE key = 'advancedReports';
UPDATE saas_feature_catalog SET monthly_price_minor = 24900, yearly_price_minor = 249000, updated_at = datetime('now') WHERE key = 'loyaltyGiftCards';
UPDATE saas_feature_catalog SET monthly_price_minor = 19900, yearly_price_minor = 199000, updated_at = datetime('now') WHERE key = 'cloudSync';

UPDATE organization_subscriptions SET amount_minor = 39900,  updated_at = datetime('now') WHERE id = 'sub-basic-001' AND plan_code = 'starter';
UPDATE organization_subscriptions SET amount_minor = 129900, updated_at = datetime('now') WHERE id = 'sub-pro-001' AND plan_code = 'pro';
UPDATE organization_subscriptions SET amount_minor = 299900, updated_at = datetime('now') WHERE id = 'sub-enterprise-001' AND plan_code = 'enterprise';
