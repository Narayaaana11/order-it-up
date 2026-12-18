-- D1 Migration 0034: Align saas_plans with complete 16-flag PlanEntitlements
-- Ensures Starter, Professional, and Enterprise plans store all 16 FeatureKey flags explicitly
-- and includes qrOrdering + customerDisplay in Professional.
--
-- SAFETY: existing active subscriptions keep their snapshotted prices and custom overrides.

UPDATE saas_plans
SET
  monthly_price_minor = 49900,
  yearly_price_minor  = 499000,
  entitlements_json   = '{"maxTerminals":1,"multiTerminal":false,"multiOutlet":false,"kdsStations":false,"waiterApp":false,"qrOrdering":false,"customerDisplay":false,"merchantUpi":false,"aiCopilot":false,"whatsappReceipts":false,"onlineAggregators":false,"deliveryDispatch":false,"tablesReservations":false,"inventoryTracking":false,"advancedReports":false,"loyaltyGiftCards":false,"cloudSync":false}',
  updated_at          = datetime('now')
WHERE code = 'starter';

UPDATE saas_plans
SET
  monthly_price_minor = 149900,
  yearly_price_minor  = 1499000,
  entitlements_json   = '{"maxTerminals":3,"multiTerminal":true,"multiOutlet":false,"kdsStations":true,"waiterApp":true,"qrOrdering":true,"customerDisplay":true,"merchantUpi":false,"aiCopilot":false,"whatsappReceipts":true,"onlineAggregators":false,"deliveryDispatch":false,"tablesReservations":true,"inventoryTracking":true,"advancedReports":true,"loyaltyGiftCards":false,"cloudSync":true}',
  updated_at          = datetime('now')
WHERE code = 'pro';

UPDATE saas_plans
SET
  monthly_price_minor = 399900,
  yearly_price_minor  = 3999000,
  entitlements_json   = '{"maxTerminals":9999,"multiTerminal":true,"multiOutlet":true,"kdsStations":true,"waiterApp":true,"qrOrdering":true,"customerDisplay":true,"merchantUpi":true,"aiCopilot":true,"whatsappReceipts":true,"onlineAggregators":true,"deliveryDispatch":true,"tablesReservations":true,"inventoryTracking":true,"advancedReports":true,"loyaltyGiftCards":true,"cloudSync":true}',
  updated_at          = datetime('now')
WHERE code = 'enterprise';
