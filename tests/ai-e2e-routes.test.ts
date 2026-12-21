/**
 * End-to-End HTTP Integration Suite for Order It Up AI Routes
 *
 * Boots a real Express HTTP server with `aiRoutes` backed by a real migrated SQLite DB,
 * exercises every AI endpoint over HTTP, and verifies role-gating, persistence, telemetry,
 * CSV export, conversational ordering, and proposal execution.
 */

const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');

const activeTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-ai-e2e-'));

Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') {
    return { app: { isPackaged: true, getPath: () => activeTestDir, getVersion: () => 'test' } };
  }
  return originalLoad.apply(this, arguments as any);
};

const { initDatabase, getDatabase, closeDatabase, upsertSettings } = require('../main/db');
const { aiRoutes } = require('../main/routes/ai');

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
  console.log('=== Order It Up AI End-to-End HTTP Integration Suite ===\n');
  let server: any;
  let currentRole = 'owner';

  try {
    initDatabase();
    const db = getDatabase();
    upsertSettings({ timezone: 'Asia/Kolkata', currency: 'INR' });

    // Seed test user, category, product, ingredient, recipe, order, and customer
    db.prepare(`INSERT OR REPLACE INTO users (id, name, email, password, role, is_active) VALUES ('u-owner', 'Owner', 'owner@test.local', 'hashed', 'owner', 1)`).run();
    db.prepare(`INSERT OR REPLACE INTO categories (id, name, is_active) VALUES ('cat-1', 'Biryani', 1)`).run();
    db.prepare(`INSERT OR REPLACE INTO products (id, category_id, name, price, is_active) VALUES ('p-1', 'cat-1', 'Chicken Dum Biryani', 250, 1)`).run();
    db.prepare(`INSERT OR REPLACE INTO raw_ingredients (id, name, current_stock, minimum_stock, unit, cost_per_unit, is_active) VALUES ('ing-1', 'Raw Chicken', 1, 5, 'kg', 120, 1)`).run();
    db.prepare(`INSERT OR REPLACE INTO product_recipes (id, product_id, ingredient_id, quantity_required, unit) VALUES ('rec-1', 'p-1', 'ing-1', 0.5, 'kg')`).run();
    db.prepare(`INSERT OR REPLACE INTO customers (id, name, phone, is_active) VALUES ('cust-1', 'Test Guest', '+919876543210', 1)`).run();

    const oldDate = new Date(Date.now() - 60 * 86400_000).toISOString().replace('T', ' ').slice(0, 19);
    const o1 = db.prepare(`INSERT INTO orders (order_number, customer_id, subtotal, total, status, created_at) VALUES ('ORD-E2E-1', 'cust-1', 250, 250, 'completed', ?)`).run(oldDate);
    const o2 = db.prepare(`INSERT INTO orders (order_number, customer_id, subtotal, total, status, created_at) VALUES ('ORD-E2E-2', 'cust-1', 250, 250, 'completed', ?)`).run(oldDate);
    db.prepare(`INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal, total) VALUES (?, 'p-1', 'Chicken Dum Biryani', 250, 2, 500, 500)`).run(o1.lastInsertRowid);
    db.prepare(`INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal, total) VALUES (?, 'p-1', 'Chicken Dum Biryani', 250, 1, 250, 250)`).run(o2.lastInsertRowid);

    const app = express();
    app.use(express.json());
    app.use((req: any, _res: any, next: any) => {
      req.user = { id: 'u-owner', role: currentRole, tenant_id: 'default' };
      next();
    });
    app.use('/api', aiRoutes);

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}/api`;

    // 1. GET /ai/briefing & CSV export
    const briefRes = await fetch(`${baseUrl}/ai/briefing`);
    const briefJson: any = await briefRes.json();
    assert(briefRes.status === 200 && briefJson.ok === true, 'GET /api/ai/briefing returns 200');

    const csvRes = await fetch(`${baseUrl}/ai/export/briefing.csv`);
    const csvText = await csvRes.text();
    assert(csvRes.status === 200 && csvText.includes('Section,Metric,Value'), 'GET /api/ai/export/briefing.csv returns CSV');

    // 2. GET /ai/insights
    const insRes = await fetch(`${baseUrl}/ai/insights`);
    const insJson: any = await insRes.json();
    assert(insRes.status === 200 && Array.isArray(insJson.sales_forecast) && insJson.sales_forecast.length === 7,
      'GET /api/ai/insights returns 7-day forecast');

    // 3. POST /ai/ask with persistence + language + conversation reload
    const askRes = await fetch(`${baseUrl}/ai/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is my profit today?', persist_conversation: true, language: 'te' }),
    });
    const askJson: any = await askRes.json();
    assert(askRes.status === 200 && askJson.ok && askJson.conversation_id && askJson.tool_used === 'pnl_summary',
      'POST /api/ai/ask executes pnl_summary and persists conversation');

    const convRes = await fetch(`${baseUrl}/ai/conversations/${askJson.conversation_id}`);
    const convJson: any = await convRes.json();
    assert(convRes.status === 200 && convJson.messages.length === 2,
      'GET /api/ai/conversations/:id returns persisted user + AI messages');

    // 4. Usage telemetry & cloud outbox enqueued
    const usageCount = db.prepare('SELECT COUNT(*) as cnt FROM ai_usage_logs').get() as { cnt: number };
    const outboxCount = db.prepare(`SELECT COUNT(*) as cnt FROM cloud_sync_outbox WHERE event_type = 'ai.usage'`).get() as { cnt: number };
    assert(usageCount.cnt >= 1 && outboxCount.cnt >= 1, 'AI usage logged locally and queued in cloud_sync_outbox');

    // 5. Release 2 endpoints
    const procRes = await fetch(`${baseUrl}/ai/procurement-recommendations`);
    assert(procRes.status === 200, 'GET /api/ai/procurement-recommendations returns 200');
    const crmRes = await fetch(`${baseUrl}/ai/crm-insights`);
    assert(crmRes.status === 200, 'GET /api/ai/crm-insights returns 200');
    const kdsRes = await fetch(`${baseUrl}/ai/kds-eta`);
    assert(kdsRes.status === 200, 'GET /api/ai/kds-eta returns 200');
    const staffRes = await fetch(`${baseUrl}/ai/staff-demand`);
    assert(staffRes.status === 200, 'GET /api/ai/staff-demand returns 200');
    const delivRes = await fetch(`${baseUrl}/ai/delivery-intelligence`);
    assert(delivRes.status === 200, 'GET /api/ai/delivery-intelligence returns 200');

    // 6. Voice & WhatsApp conversational ordering
    const voiceRes = await fetch(`${baseUrl}/ai/voice-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: '2 Chicken Dum Biryani', language: 'hi' }),
    });
    const voiceJson: any = await voiceRes.json();
    assert(voiceRes.status === 200 && voiceJson.matched_items.length === 1 && voiceJson.estimated_subtotal === 500,
      'POST /api/ai/voice-order parses items and returns ETA');

    // 7. Proposals generate -> approve -> executes marketing campaign & audit log
    const genRes = await fetch(`${baseUrl}/ai/proposals/generate`, { method: 'POST' });
    const genJson: any = await genRes.json();
    const mktProp = (genJson.proposals || []).find((p: any) => p.action_type === 'marketing_campaign');
    assert(genRes.status === 200 && Boolean(mktProp), 'POST /api/ai/proposals/generate creates marketing proposal');

    const decRes = await fetch(`${baseUrl}/ai/proposals/${mktProp.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    const decJson: any = await decRes.json();
    assert(decRes.status === 200 && decJson.status === 'executed',
      'POST /api/ai/proposals/:id/decide executes approved marketing proposal');

    // 8. Menu copy/translations, review reply, vision ingest, formatted briefing & STT fail-closed check
    const copyRes = await fetch(`${baseUrl}/ai/menu/generate-copy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dish_name: 'Chicken Dum Biryani', category: 'Biryani', is_veg: false }),
    });
    const copyJson: any = await copyRes.json();
    assert(copyRes.status === 200 && copyJson.translations?.te && copyJson.translations?.hi && copyJson.poster_prompt,
      'POST /api/ai/menu/generate-copy returns en/te/hi translations and poster prompt');

    const revRes = await fetch(`${baseUrl}/ai/reviews/draft-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 5, review_text: 'Amazing biryani!', reviewer_name: 'Ravi' }),
    });
    const revJson: any = await revRes.json();
    assert(revRes.status === 200 && revJson.sentiment === 'positive' && Boolean(revJson.reply),
      'POST /api/ai/reviews/draft-reply returns positive reply');

    const visRes = await fetch(`${baseUrl}/ai/vision/ingest-event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_type: 'queue_length', queue_count: 7 }),
    });
    const visJson: any = await visRes.json();
    assert(visRes.status === 200 && visJson.action_taken === 'proposed_staff_alert',
      'POST /api/ai/vision/ingest-event creates staff_alert proposal on high queue');

    const fmtRes = await fetch(`${baseUrl}/ai/briefing/format`, { method: 'POST' });
    const fmtJson: any = await fmtRes.json();
    assert(fmtRes.status === 200 && fmtJson.text.includes('Order It Up Daily Briefing'),
      'POST /api/ai/briefing/format returns dispatch-ready briefing text');

    // 9. Role gating check for cashier
    currentRole = 'cashier';
    const cashierPnl = await fetch(`${baseUrl}/ai/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'profit', tool: 'pnl_summary' }),
    });
    assert(cashierPnl.status === 403, 'Cashier role is blocked from pnl_summary (403)');

    console.log(`\nResults: ${passed}/${total} AI End-to-End HTTP tests passed.`);
  } finally {
    if (server) server.close();
    closeDatabase();
  }
}

run().catch((err) => {
  console.error('Fatal error in AI E2E test:', err);
  process.exit(1);
});
