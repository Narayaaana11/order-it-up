-- D1 Migration 0030: Modular Feature Entitlements, Custom Quotes & Requested Features
-- Adds per-organization feature entitlement overrides, quote notes, pilot requested features,
-- and the canonical modular feature catalog table.

ALTER TABLE organization_subscriptions
  ADD COLUMN entitlements_override_json TEXT;

ALTER TABLE organization_subscriptions
  ADD COLUMN quote_notes TEXT;

ALTER TABLE pilot_access_requests
  ADD COLUMN requested_features_json TEXT;

CREATE TABLE IF NOT EXISTS saas_feature_catalog (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  monthly_price_minor INTEGER NOT NULL CHECK (monthly_price_minor >= 0),
  yearly_price_minor INTEGER NOT NULL CHECK (yearly_price_minor >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO saas_feature_catalog
  (key, name, description, category, monthly_price_minor, yearly_price_minor, sort_order, created_at, updated_at)
VALUES
  ('multiTerminal', 'Multi-Terminal POS', 'Connect multiple billing counters to the same restaurant database.', 'scale', 19900, 199000, 1, datetime('now'), datetime('now')),
  ('multiOutlet', 'Multi-Outlet HQ', 'Centralized HQ dashboard, branch hierarchy, and inter-branch stock transfers.', 'scale', 99900, 999000, 2, datetime('now'), datetime('now')),
  ('kdsStations', 'Kitchen Display System (KDS)', 'Real-time standalone KDS (:3002), station routing, and prep timers.', 'kitchen_floor', 29900, 299000, 3, datetime('now'), datetime('now')),
  ('waiterApp', 'Waiter / Server App', 'Mobile & tablet waiter station (:3003 / /tablet-waiter) for tableside ordering.', 'kitchen_floor', 19900, 199000, 4, datetime('now'), datetime('now')),
  ('tablesReservations', 'Tables & Reservations', 'Interactive floorplan, table status tracking, and guest reservations.', 'kitchen_floor', 19900, 199000, 5, datetime('now'), datetime('now')),
  ('qrOrdering', 'Customer QR Ordering', 'Self-service table QR menu and live order submission to POS.', 'growth', 29900, 299000, 6, datetime('now'), datetime('now')),
  ('customerDisplay', 'Customer-Facing Display', 'Secondary screen showing live cart items, totals, and payment QR.', 'kitchen_floor', 9900, 99000, 7, datetime('now'), datetime('now')),
  ('merchantUpi', 'Merchant / Gateway UPI & Card', 'Automated Razorpay/gateway UPI & card verification, webhooks, and soundbox sync.', 'payments', 29900, 299000, 8, datetime('now'), datetime('now')),
  ('aiCopilot', 'AI Copilot & Insights', 'Natural-language AI assistant for sales insights, menu optimization, and ops.', 'intelligence', 49900, 499000, 9, datetime('now'), datetime('now')),
  ('whatsappReceipts', 'WhatsApp Receipts & Bot', 'Send digital bills via WhatsApp and automate customer notifications.', 'growth', 29900, 299000, 10, datetime('now'), datetime('now')),
  ('onlineAggregators', 'Online Aggregators (Swiggy / Zomato)', 'Ingest and manage third-party delivery aggregator orders inside POS.', 'growth', 49900, 499000, 11, datetime('now'), datetime('now')),
  ('deliveryDispatch', 'In-House Delivery Dispatch', 'Assign riders, track delivery handoffs, and reconcile COD collections.', 'operations', 19900, 199000, 12, datetime('now'), datetime('now')),
  ('inventoryTracking', 'Inventory, Recipes & Vendors', 'Ingredient stock ledger, recipe COGS, purchase orders, and vendor management.', 'operations', 39900, 399000, 13, datetime('now'), datetime('now')),
  ('advancedReports', 'Advanced Reports, Expenses & Tax', 'Detailed analytics, expense tracking, GST/tax packs, e-invoicing, and SAF-T.', 'intelligence', 39900, 399000, 14, datetime('now'), datetime('now')),
  ('loyaltyGiftCards', 'Loyalty, Gift Cards & House Accounts', 'Customer wallet, loyalty points, gift cards, and corporate house accounts.', 'growth', 29900, 299000, 15, datetime('now'), datetime('now')),
  ('cloudSync', 'Cloud Sync & Automated Backups', 'Real-time Cloud D1 sync plus automated S3 / Google Drive / MongoDB backups.', 'operations', 29900, 299000, 16, datetime('now'), datetime('now'));
