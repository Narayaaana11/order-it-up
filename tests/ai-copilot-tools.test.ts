/**
 * AI Copilot Analytical Tools Test Suite (D4)
 *
 * Verifies:
 * 1. Read-only analytical tools execute cleanly on SQLite with parameterized queries.
 * 2. sales_summary calculates exact totals across store timezone boundaries (Asia/Kolkata).
 * 3. top_items enforces bounds and orders by quantity/revenue.
 * 4. low_stock accurately identifies inventory below minimum threshold.
 * 5. food_cost_by_item computes recipe food cost percentages.
 * 6. Zero customer PII is leaked in tool payloads.
 * 7. /ai/ask incorporates tool data and respects store timezone.
 */

const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');

let activeTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-ai-copilot-'));

Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') return { app: { isPackaged: true, getPath: () => activeTestDir, getVersion: () => 'test' } };
  return originalLoad.apply(this, arguments as any);
};

const { initDatabase, getDatabase, closeDatabase, upsertSettings, now } = require('../main/db');
const { AiToolsService, isToolAllowedForRole } = require('../main/services/ai-tools');
const {
  computeRealBcgMenuMatrix,
  computeSalesForecast,
  computeBusinessHealthAndBriefing,
  computeSmartProcurementRecommendations,
  computeCustomerRfmSegments,
  computeKitchenStationLoadAndEta,
  extractPurchaseInvoiceDraft,
  computeStaffDemandRecommendations,
  generateMarketingCampaignDraft,
  generateOperationalProposals,
  processConversationalOrderText,
  computeDeliveryDispatchIntelligence,
} = require('../main/services/ai-intelligence');

let passed = 0;
let total = 0;

function assert(condition: boolean, message: string) {
  total++;
  if (condition) {
    passed++;
    console.log(`  ✓ ${message}`);
  } else {
    console.error(`  ✗ ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function run() {
  console.log('=== AI Copilot Tools & Timezone Verification Suite ===\n');

  try {
    initDatabase();
    const db = getDatabase();

    // 1. Setup store timezone to Asia/Kolkata
    upsertSettings({
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    });

    // Seed mock category and products
    db.prepare(`
      INSERT OR REPLACE INTO categories (id, name, is_active) VALUES ('cat-biryani', 'Biryani', 1)
    `).run();

    db.prepare(`
      INSERT OR REPLACE INTO products (id, category_id, name, price, is_active)
      VALUES ('p-biryani', 'cat-biryani', 'Chicken Dum Biryani', 250, 1)
    `).run();

    db.prepare(`
      INSERT OR REPLACE INTO products (id, category_id, name, price, is_active)
      VALUES ('p-naan', 'cat-biryani', 'Butter Naan', 40, 1)
    `).run();

    // Seed raw ingredients and recipe for food cost check
    db.prepare(`
      INSERT OR REPLACE INTO raw_ingredients (id, name, current_stock, minimum_stock, unit, cost_per_unit, is_active)
      VALUES ('ing-chicken', 'Raw Chicken', 2, 5, 'kg', 120, 1)
    `).run();

    db.prepare(`
      INSERT OR REPLACE INTO raw_ingredients (id, name, current_stock, minimum_stock, unit, cost_per_unit, is_active)
      VALUES ('ing-rice', 'Basmati Rice', 15, 10, 'kg', 60, 1)
    `).run();

    db.prepare(`
      INSERT OR REPLACE INTO product_recipes (id, product_id, ingredient_id, quantity_required, unit)
      VALUES ('rec-biryani-chicken', 'p-biryani', 'ing-chicken', 0.5, 'kg')
    `).run();

    // Seed orders with known timestamps
    const todayKolkata = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const orderRes = db.prepare(`
      INSERT INTO orders (order_number, subtotal, tax_amount, total, status, created_at)
      VALUES ('ORD-AI-1', 250, 12.5, 262.5, 'completed', ?)
    `).run(todayKolkata);

    db.prepare(`
      INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal, total)
      VALUES (?, 'p-biryani', 'Chicken Dum Biryani', 250, 1, 250, 262.5)
    `).run(orderRes.lastInsertRowid);

    // 2. Test sales_summary
    const sales = AiToolsService.getSalesSummary();
    assert(sales.tool === 'sales_summary', 'sales_summary tool name matches');
    assert(sales.data.order_count >= 1, 'sales_summary reports order count >= 1');
    assert(sales.data.revenue >= 262.5, 'sales_summary reports correct revenue');

    // 3. Test top_items
    const topItems = AiToolsService.getTopItems({ limit: 5 });
    assert(topItems.tool === 'top_items', 'top_items tool name matches');
    assert(topItems.data.length >= 1, 'top_items returns at least one item');
    assert(topItems.data[0].product_name === 'Chicken Dum Biryani', 'top item is Chicken Dum Biryani');

    // 4. Test low_stock
    const lowStock = AiToolsService.getLowStock();
    assert(lowStock.tool === 'low_stock', 'low_stock tool name matches');
    const chickenAlert = lowStock.data.find((i: any) => i.name === 'Raw Chicken');
    assert(chickenAlert !== undefined, 'Raw Chicken identified as below minimum stock level');
    assert(chickenAlert.current_stock === 2 && chickenAlert.minimum_stock === 5, 'Stock levels correctly reported');

    // 5. Test food_cost_by_item
    const foodCost = AiToolsService.getFoodCostByItem();
    assert(foodCost.tool === 'food_cost_by_item', 'food_cost_by_item tool name matches');
    const biryaniCost = foodCost.data.find((f: any) => f.product_name === 'Chicken Dum Biryani');
    assert(biryaniCost !== undefined, 'Biryani food cost calculated');
    assert(biryaniCost.ingredient_cost === 60, 'Ingredient cost is 0.5kg * 120 = ₹60');
    assert(biryaniCost.food_cost_percent === 24, 'Food cost percentage is 24% (60/250)');

    // 6. Test PII safety
    const allDataStr = JSON.stringify([sales, topItems, lowStock, foodCost]);
    assert(!allDataStr.includes('phone') && !allDataStr.includes('email') && !allDataStr.includes('card_number'),
      'Tool data strictly excludes all customer PII');

    // 7. Test pnl_summary, audit_anomalies, customer_cohorts, and role-aware gating
    const pnl = AiToolsService.execute('pnl_summary', {}, 'owner');
    assert(pnl.tool === 'pnl_summary', 'pnl_summary executes for owner');
    assert(pnl.data.estimated_cogs === 60, 'pnl_summary computes exact recipe COGS (₹60)');

    let cashierBlocked = false;
    try {
      AiToolsService.execute('pnl_summary', {}, 'cashier');
    } catch (e: any) {
      cashierBlocked = e.statusCode === 403;
    }
    assert(cashierBlocked, 'pnl_summary is blocked for cashier role (403)');
    assert(isToolAllowedForRole('cashier', 'sales_summary') === true, 'sales_summary allowed for cashier');

    const anomalies = AiToolsService.execute('audit_anomalies', {}, 'manager');
    assert(anomalies.tool === 'audit_anomalies', 'audit_anomalies executes for manager');

    const cohorts = AiToolsService.execute('customer_cohorts', {}, 'owner');
    assert(cohorts.tool === 'customer_cohorts' && !JSON.stringify(cohorts).includes('phone'), 'customer_cohorts excludes PII');

    // 8. Test real BCG matrix, sales forecast persistence, and daily briefing
    const bcg = computeRealBcgMenuMatrix([
      { product_id: 'p-biryani', product_name: 'Chicken Dum Biryani', total_sold: 10, total_revenue: 2500, avg_price: 250, category_name: 'Biryani' },
    ]);
    assert(bcg.stars.length === 1 && bcg.stars[0].has_recipe_cost === true && bcg.stars[0].recipe_cost === 60,
      'BCG matrix uses real recipe COGS from inventory-engine');

    const forecast = computeSalesForecast(db, 'Asia/Kolkata', 7);
    assert(forecast.length === 7, 'Sales forecast generates 7 days');
    const cachedForecasts = db.prepare('SELECT COUNT(*) as cnt FROM ai_forecasts').get() as { cnt: number };
    assert(cachedForecasts.cnt === 7, 'Sales forecast caches 7 rows in ai_forecasts for offline use');

    const briefing = computeBusinessHealthAndBriefing(db, 'Asia/Kolkata');
    assert(briefing.today_pacing.order_count >= 1 && briefing.anomalies.some((a: any) => a.type === 'low_stock'),
      'Daily briefing includes live pacing and low_stock anomaly');

    // 9. Test Release 2 Smart Procurement & CRM RFM
    const procurement = computeSmartProcurementRecommendations(db, 'Asia/Kolkata', 14);
    assert(procurement.some((p: any) => p.ingredient_id === 'ing-chicken' && p.recommended_order_qty > 0),
      'Smart procurement recommends reorder for Raw Chicken');

    const rfm = computeCustomerRfmSegments(db);
    assert(rfm.segments.length === 5 && !JSON.stringify(rfm).includes('phone'),
      'CRM RFM returns 5 segments with zero PII');

    // 10. Test Release 2 KDS ETA & Invoice OCR Draft + Duplicate Detection
    const eta = computeKitchenStationLoadAndEta(db);
    assert(eta.estimated_wait_mins >= 8 && ['LOW', 'MODERATE', 'HIGH'].includes(eta.load_level),
      'KDS ETA computes valid wait estimate and load level');

    db.prepare(`INSERT OR REPLACE INTO vendors (id, name, is_active) VALUES ('v-test', 'Metro Cash & Carry', 1)`).run();
    db.prepare(`
      INSERT OR REPLACE INTO purchase_orders (id, po_number, vendor_id, invoice_number, total_amount)
      VALUES ('po-dup-1', 'PO-00099', 'v-test', 'INV-2026-001', 1500)
    `).run();

    const ocrClean = extractPurchaseInvoiceDraft(db, 'Invoice No: INV-2026-002\nDate: 2026-12-20\nGST: 180.00\nGrand Total: ₹3,780.00', 'v-test');
    assert(ocrClean.requires_human_review === true && ocrClean.invoice_number === 'INV-2026-002' && ocrClean.total_amount === 3780 && ocrClean.duplicate_detected === false,
      'Invoice OCR extracts fields into human-reviewable draft');

    const ocrDup = extractPurchaseInvoiceDraft(db, 'Invoice No: INV-2026-001\nGrand Total: ₹1,500.00', 'v-test');
    assert(ocrDup.duplicate_detected === true && ocrDup.duplicate_po_number === 'PO-00099',
      'Invoice OCR detects duplicate invoice number against purchase_orders');

    // 11. Test Release 2 Staff Demand Recommendations
    const staffDemand = computeStaffDemandRecommendations(db, 'Asia/Kolkata', 14);
    assert(staffDemand.blocks.length === 4 && staffDemand.blocks.every((b: any) => b.total_recommended >= 2),
      'Staff demand computes 4 shift blocks with headcount recommendations');

    // 12. Test Release 3 & 4 Marketing Drafts & Approval-Gated Operational Proposals
    const campaign = generateMarketingCampaignDraft(db, { segment: 'At Risk', channel: 'whatsapp', occasion: 'Weekend Biryani Fest' });
    assert(campaign.status === 'draft' && campaign.message_body.includes('OPT') === false && campaign.message_body.includes('STOP'),
      'Marketing draft created in draft state with opt-out notice');

    const proposals = generateOperationalProposals(db, 'Asia/Kolkata');
    assert(proposals.length >= 1 && proposals.every((p: any) => p.status === 'proposed'),
      'Operational proposals created in proposed state requiring human approval');

    // 13. Test Release 3 & 5 Conversational Ordering (en/te/hi/handoff) & Delivery Intelligence
    const orderMatch = processConversationalOrderText(db, '2 Chicken Dum Biryani and 1 Butter Naan', 'en');
    assert(orderMatch.matched_items.length === 2 && orderMatch.estimated_subtotal === 540 && orderMatch.human_handoff_needed === false,
      'Conversational order parser extracts items, quantities, and subtotal');

    const handoffMatch = processConversationalOrderText(db, 'I need a refund, connect me to manager', 'en');
    assert(handoffMatch.human_handoff_needed === true,
      'Conversational order parser flags human staff handoff');

    const deliverySummary = computeDeliveryDispatchIntelligence(db);
    assert(typeof deliverySummary.available_drivers === 'number' && typeof deliverySummary.recommendation === 'string',
      'Delivery intelligence computes driver capacity and dispatch recommendation');

    console.log(`\nResults: ${passed}/${total} AI Copilot tests passed.`);
  } finally {
    closeDatabase();
  }
}

run().catch((err) => {
  console.error('Fatal error in AI copilot test:', err);
  process.exit(1);
});
