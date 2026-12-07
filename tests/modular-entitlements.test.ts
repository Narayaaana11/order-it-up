/**
 * Modular Feature Entitlements, Quote Calculator & Free Bill UPI QR Test Suite
 *
 * Usage: node tests/run-electron-node-test.cjs tests/modular-entitlements.test.ts
 */

const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oiu-modular-entitlements-'));
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') {
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  }
  return originalLoad.apply(this, arguments as any);
};

const {
  BASE_POS_MONTHLY_MINOR,
  EXTRA_TERMINAL_MONTHLY_MINOR,
  CORE_ONLY_ENTITLEMENTS,
  calculateFeatureQuote,
  normalizeEntitlements,
} = require('../shared/feature-catalog');

const {
  initTestDb,
  createApp,
  startServer,
  seedOwnerUser,
  api,
  assert,
  assertEqual,
  closeDatabase,
} = require('./helpers/test-setup');

const { aiRoutes } = require('../main/routes/ai');
const { billRoutes } = require('../main/routes/bills');
const { subscriptionService } = require('../main/services/subscription');

async function main() {
  console.log('=== Modular Feature Entitlements & Quote Verification ===\n');

  // 1. Quote calculation: Monthly vs Annual (2 months free)
  const miniEntitlements = normalizeEntitlements({ ...CORE_ONLY_ENTITLEMENTS, maxTerminals: 1 });
  const miniMonthly = calculateFeatureQuote({ entitlements: miniEntitlements, billingCycle: 'monthly' });
  const miniAnnual = calculateFeatureQuote({ entitlements: miniEntitlements, billingCycle: 'yearly' });

  assertEqual(miniMonthly.effectiveAmountMinor, BASE_POS_MONTHLY_MINOR, 'Mini POS monthly equals base price');
  assertEqual(miniAnnual.effectiveAmountMinor, BASE_POS_MONTHLY_MINOR * 10, 'Mini POS annual equals 10x monthly (2 months free)');
  assertEqual(miniAnnual.annualSavingsMinor, BASE_POS_MONTHLY_MINOR * 2, 'Annual savings equals 2 months');

  // 2. Add-ons + Extra Terminals quote math
  const customEntitlements = normalizeEntitlements({
    ...CORE_ONLY_ENTITLEMENTS,
    maxTerminals: 3,
    multiTerminal: true,
    aiCopilot: true,
    kdsStations: true,
  });
  const customAnnual = calculateFeatureQuote({ entitlements: customEntitlements, billingCycle: 'yearly' });
  const expectedMonthly = BASE_POS_MONTHLY_MINOR + 19900 + 49900 + 29900 + 2 * EXTRA_TERMINAL_MONTHLY_MINOR;
  assertEqual(customAnnual.computedMonthlyMinor, expectedMonthly, 'Custom bundle monthly sum is exact');
  assertEqual(customAnnual.effectiveAmountMinor, expectedMonthly * 10, 'Custom bundle annual is 10x monthly');

  // 3. Backend SQLite persistence & route gating
  const db = await initTestDb(testDir);
  const app = createApp({ '/api': aiRoutes, '/api/bills': billRoutes });
  const server = await startServer(app);

  try {
    const owner = await seedOwnerUser(db, server.baseUrl);
    const headers = { Authorization: `Bearer ${owner.token}` };

    // Sync a mini-restaurant bundle (Core POS + Free Bill UPI QR only; AI Copilot & Merchant UPI disabled)
    subscriptionService.syncFromCloud({
      status: 'active',
      plan: 'starter',
      billing_cycle: 'yearly',
      amount_minor: BASE_POS_MONTHLY_MINOR * 10,
      entitlements: miniEntitlements,
    });

    const info = subscriptionService.getSubscriptionInfo();
    assertEqual(info.isCustomBundle, true, 'SQLite marks synced entitlements as custom bundle');
    assertEqual(info.billingCycle, 'yearly', 'SQLite persists yearly billing cycle');
    assertEqual(info.entitlements.aiCopilot, false, 'AI Copilot is disabled');
    assertEqual(info.entitlements.merchantUpi, false, 'Merchant UPI is disabled');

    // Disabled AI Copilot route returns 403 FEATURE_NOT_ENABLED
    const aiRes = await api(server.baseUrl, '/api/ai/insights', { method: 'GET', headers });
    assertEqual(aiRes.status, 403, 'Disabled AI Copilot endpoint returns 403');
    assertEqual(aiRes.data?.code, 'FEATURE_NOT_ENABLED', 'AI Copilot returns FEATURE_NOT_ENABLED code');

    // Disabled Merchant UPI reconcile route returns 403 FEATURE_NOT_ENABLED
    const reconcileRes = await api(server.baseUrl, '/api/bills/999/upi-reconcile', {
      method: 'POST',
      body: { amount: 100, utr: '123456789012', status: 'SUCCESS' },
      headers,
    });
    assertEqual(reconcileRes.status, 403, 'Disabled Merchant UPI reconcile endpoint returns 403');
    assertEqual(reconcileRes.data?.code, 'FEATURE_NOT_ENABLED', 'Merchant UPI reconcile returns FEATURE_NOT_ENABLED');

    // Core POS Free Bill UPI QR remains operational even when merchantUpi is false
    const qrSlipRes = await api(server.baseUrl, '/api/bills/qr-slip', {
      method: 'POST',
      body: { amount: 250 },
      headers,
    });
    assertEqual(qrSlipRes.status, 200, 'Free Bill UPI QR slip creation works in Core POS');
    assert(Boolean(qrSlipRes.data?.qr_data_url), 'Free Bill UPI QR returns qr_data_url');
    assert(Boolean(qrSlipRes.data?.intent_id), 'Free Bill UPI QR returns intent_id');

    const confirmRes = await api(server.baseUrl, `/api/bills/qr-slip/${qrSlipRes.data.intent_id}/confirm`, {
      method: 'POST',
      body: {},
      headers,
    });
    assertEqual(confirmRes.status, 200, 'Manual cashier verification of Free Bill UPI QR succeeds');

    // Real-time entitlement update enables AI Copilot immediately
    subscriptionService.syncFromCloud({
      status: 'active',
      plan: 'starter',
      billing_cycle: 'yearly',
      entitlements: { ...miniEntitlements, aiCopilot: true },
    });
    const aiEnabledRes = await api(server.baseUrl, '/api/ai/insights', { method: 'GET', headers });
    assert(aiEnabledRes.status !== 403, 'AI Copilot endpoint is unlocked immediately after entitlement sync');

    console.log('\n✅ All modular entitlement tests passed!');
  } finally {
    await new Promise<void>((resolve) => server.server.close(() => resolve()));
    closeDatabase();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
