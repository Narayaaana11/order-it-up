import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { CountryPack } from '../shared/tax/types';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oiu-rw-pos-'));
const Module = require('module');
const originalLoad = Module._load;
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') {
    return { app: { isPackaged: true, getPath: () => tmpDir, getVersion: () => '1.0.0-test' } };
  }
  return originalLoad.apply(this, arguments as any);
};

process.env.USER_DATA_PATH = tmpDir;
process.env.JWT_SECRET = 'test-secret-key-for-real-world-pos-suite';
process.env.UPI_WEBHOOK_SECRET = 'upi-secret-123';

const jwt = require('jsonwebtoken');
const { initDatabase, closeDatabase, getDatabase } = require('../main/db');
const { registerRoutes } = require('../main/routes');
const { getJWTSecret } = require('../main/routes/auth');
const { TaxEngine } = require('../main/services/tax-engine');

async function runTests() {
  await initDatabase();
  const db = getDatabase();

  // Seed owner, cashier, server, category, product, table, customer
  const bcrypt = require('bcryptjs');
  const ownerId = 'usr-owner-rw';
  const cashierId = 'usr-cashier-rw';
  const serverId = 'usr-server-rw';
  const passHash = bcrypt.hashSync('Password123', 10);
  const pin1234 = bcrypt.hashSync('1234', 10);
  const pin5678 = bcrypt.hashSync('5678', 10);

  db.prepare(`
    INSERT INTO users (id, name, email, password, role, pin_hash, is_active)
    VALUES (?, 'Owner', 'owner@rw.test', ?, 'owner', ?, 1)
  `).run(ownerId, passHash, pin1234);
  db.prepare(`
    INSERT INTO users (id, name, email, password, role, pin_hash, is_active)
    VALUES (?, 'Cashier', 'cashier@rw.test', ?, 'cashier', ?, 1)
  `).run(cashierId, passHash, pin5678);
  db.prepare(`
    INSERT INTO users (id, name, email, password, role, is_active)
    VALUES (?, 'Server', 'server@rw.test', ?, 'server', 1)
  `).run(serverId, passHash);

  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('split_checks_enabled', 'true')").run();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('country', 'IN')").run();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('currency', 'INR')").run();

  db.prepare("INSERT INTO categories (id, name, sort_order) VALUES ('cat-1', 'Mains', 1)").run();
  db.prepare(`
    INSERT INTO products (id, category_id, name, price, is_active, track_inventory, stock_quantity, auto_86_on_zero, allow_open_price)
    VALUES ('prod-std', 'cat-1', 'Burger', 200, 1, 1, 2, 1, 0)
  `).run();
  db.prepare(`
    INSERT INTO products (id, category_id, name, price, is_active, allow_open_price)
    VALUES ('prod-open', 'cat-1', 'Market Fish', 0, 1, 1)
  `).run();
  db.prepare("INSERT INTO tables (id, number, capacity, status) VALUES ('tbl-1', 'T1', 4, 'available')").run();

  const app = express();
  app.use(express.json());
  app.use('/api', (req, _res, next) => {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) {
      try {
        (req as any).user = jwt.verify(auth.slice(7), getJWTSecret());
      } catch {}
    }
    next();
  });
  registerRoutes(app);

  const server = app.listen(0);
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}/api`;

  async function apiFetch(p: string, opts: RequestInit = {}, token?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts.headers as any || {}) };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${base}${p}`, { ...opts, headers });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  try {
    // 1. Staff PIN login (cashier + owner)
    const pinRes = await apiFetch('/auth/pin-login', { method: 'POST', body: JSON.stringify({ pin: '5678' }) });
    assert.equal(pinRes.status, 200, 'Cashier PIN login should succeed');
    const cashierToken = pinRes.body.access_token;

    const ownerPinRes = await apiFetch('/auth/pin-login', { method: 'POST', body: JSON.stringify({ pin: '1234' }) });
    assert.equal(ownerPinRes.status, 200, 'Owner PIN login should succeed');
    const ownerToken = ownerPinRes.body.access_token;

    // 2. Timeclock lifecycle
    assert.equal((await apiFetch('/staff/clock-in', { method: 'POST' }, cashierToken)).status, 201);
    assert.equal((await apiFetch('/staff/break-start', { method: 'POST' }, cashierToken)).status, 200);
    assert.equal((await apiFetch('/staff/break-end', { method: 'POST' }, cashierToken)).status, 200);
    assert.equal((await apiFetch('/staff/clock-out', { method: 'POST' }, cashierToken)).status, 200);

    // 3. Waitlist no_show constraint check
    const wlCreate = await apiFetch('/reservations/waitlist', {
      method: 'POST',
      body: JSON.stringify({ customer_name: 'Alice', customer_phone: '+919876543210', party_size: 2 }),
    }, cashierToken);
    assert.equal(wlCreate.status, 201);
    const wlNoShow = await apiFetch(`/reservations/waitlist/${wlCreate.body.entry.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'no_show' }),
    }, cashierToken);
    assert.equal(wlNoShow.status, 200, 'Waitlist no_show status must succeed');

    // 4. Concurrent dine-in table guard + open-price + seat_number + held course
    const ord1 = await apiFetch('/orders', {
      method: 'POST',
      body: JSON.stringify({
        type: 'dine_in',
        table_id: 'tbl-1',
        items: [
          { product_id: 'prod-std', quantity: 2, seat_number: 1, firing_status: 'fired' },
          { product_id: 'prod-open', quantity: 1, unit_price: 450, seat_number: 2, firing_status: 'held', course: 'main' },
        ],
      }),
    }, cashierToken);
    assert.equal(ord1.status, 201, `Order creation failed: ${JSON.stringify(ord1.body)}`);
    const orderId = ord1.body.order.id;

    // Auto-86 check: prod-std had stock 2 and auto_86_on_zero=1, so it should now be inactive
    const prodAfter = db.prepare('SELECT is_active, stock_quantity FROM products WHERE id = ?').get('prod-std') as any;
    assert.equal(prodAfter.stock_quantity, 0);
    assert.equal(prodAfter.is_active, 0, 'Product with auto_86_on_zero=1 must auto-disable at 0 stock');

    // Concurrent dine-in order on occupied tbl-1 must fail with 409
    const ordDup = await apiFetch('/orders', {
      method: 'POST',
      body: JSON.stringify({ type: 'dine_in', table_id: 'tbl-1', items: [{ product_id: 'prod-open', quantity: 1, unit_price: 100 }] }),
    }, cashierToken);
    assert.equal(ordDup.status, 409);

    // KDS must hide held items
    const kdsRes = await apiFetch('/kds/orders', {}, ownerToken);
    assert.equal(kdsRes.status, 200);
    const kdsOrder = kdsRes.body.orders.find((o: any) => o.id === orderId);
    assert.ok(kdsOrder);
    assert.equal(kdsOrder.items.length, 1, 'Held item must not appear on KDS');

    // Rush order toggle
    assert.equal((await apiFetch(`/orders/${orderId}/rush`, { method: 'PATCH', body: JSON.stringify({ is_rush: true }) }, cashierToken)).status, 200);

    // 5. Split check by seat
    const billRes = await apiFetch('/bills/generate', { method: 'POST', body: JSON.stringify({ order_id: orderId }) }, cashierToken);
    assert.equal(billRes.status, 201, `Bill generate failed: ${JSON.stringify(billRes.body)}`);
    const billId = billRes.body.bill.id;
    const splitRes = await apiFetch(`/bills/${billId}/split-check`, {
      method: 'POST',
      body: JSON.stringify({ split_type: 'seat' }),
    }, cashierToken);
    assert.equal(splitRes.status, 201, `Seat split failed: ${JSON.stringify(splitRes.body)}`);
    assert.equal(splitRes.body.bills.length, 2);

    // 6. Gift card issue + payment
    const gcRes = await apiFetch('/gift-cards', {
      method: 'POST',
      body: JSON.stringify({ code: 'GIFT-1000', initial_balance_cents: 100000 }),
    }, cashierToken);
    assert.equal(gcRes.status, 201, `Gift card issue failed: ${JSON.stringify(gcRes.body)}`);
    const payGc = await apiFetch(`/bills/${splitRes.body.bills[0].id}/payment`, {
      method: 'POST',
      body: JSON.stringify({ method: 'gift_card', gift_card_code: 'GIFT-1000' }),
    }, cashierToken);
    assert.equal(payGc.status, 200);

    // 7. House account + payment
    const haRes = await apiFetch('/house-accounts', {
      method: 'POST',
      body: JSON.stringify({ name: 'Acme Corp', credit_limit_cents: 500000 }),
    }, ownerToken);
    assert.equal(haRes.status, 201);
    const payHa = await apiFetch(`/bills/${splitRes.body.bills[1].id}/payment`, {
      method: 'POST',
      body: JSON.stringify({ method: 'house_account', house_account_id: haRes.body.house_account.id }),
    }, cashierToken);
    assert.equal(payHa.status, 200);

    // 8. UPI webhook fail-closed without signature & succeeds with valid HMAC
    const unauthUpi = await apiFetch('/bills/upi-webhook', { method: 'POST', body: JSON.stringify({ bill_id: billId, amount: 10 }) });
    assert.equal(unauthUpi.status, 401, 'Unauthenticated/unsigned UPI webhook must fail closed');

    const upiPayload = JSON.stringify({ bill_id: 999999, amount: 10, utr: 'UTR123' });
    const sig = createHmac('sha256', 'upi-secret-123').update(upiPayload).digest('hex');
    const signedUpi = await apiFetch('/bills/upi-webhook', {
      method: 'POST',
      headers: { 'x-webhook-signature': sig },
      body: upiPayload,
    });
    assert.notEqual(signedUpi.status, 401);
    assert.notEqual(signedUpi.status, 403);

    // 9. Cash drawer session & paid-in/out movements
    assert.equal((await apiFetch('/cash-closures/sessions/open', { method: 'POST', body: JSON.stringify({ opening_float_cents: 10000 }) }, cashierToken)).status, 201);
    assert.equal((await apiFetch('/cash-closures/movements', { method: 'POST', body: JSON.stringify({ type: 'paid_out', amount_cents: 500, reason: 'Ice bag' }) }, cashierToken)).status, 201);

    // 10. Delivery driver assign & COD settle
    const drv = await apiFetch('/delivery/drivers', { method: 'POST', body: JSON.stringify({ name: 'Ravi', phone: '+919999888877' }) }, ownerToken);
    assert.equal(drv.status, 201);
    const delOrder = await apiFetch('/orders', {
      method: 'POST',
      body: JSON.stringify({ type: 'delivery', items: [{ product_id: 'prod-open', quantity: 1, unit_price: 250 }] }),
    }, cashierToken);
    assert.equal(delOrder.status, 201);
    assert.equal((await apiFetch('/delivery/assign', { method: 'POST', body: JSON.stringify({ order_id: delOrder.body.order.id, driver_id: drv.body.driver.id }) }, cashierToken)).status, 200);
    assert.equal((await apiFetch(`/delivery/${delOrder.body.order.id}/settle-cod`, { method: 'POST', body: JSON.stringify({ cod_amount: 250 }) }, cashierToken)).status, 200);

    // 11. TaxEngine orderType differentiation
    const pack: CountryPack = {
      id: 'test-pack',
      publisher: 'test',
      country: 'DE',
      jurisdiction: 'DE',
      version: '1.0.0',
      schemaVersion: 1,
      effectiveFrom: '2024-01-01',
      currency: 'EUR',
      businessTypes: ['restaurant'],
      taxRounding: { method: 'half_up', policy: 'line', decimalPlaces: 2 },
      payableRounding: { method: 'half_up', increment: '0.01' },
      defaultCategories: { item: 'food', delivery: 'food', packaging: 'food', service_charge: 'food', addon: 'food' },
      unclassifiedCategoryId: 'food',
      categories: [{ id: 'food', label: 'Food', ruleIds: ['dine_in_19', 'takeaway_7'] }],
      rules: [
        { id: 'dine_in_19', label: 'VAT 19%', categoryIds: ['food'], type: 'percent', rate: '19', conditions: { orderTypes: ['dine_in'] } as any },
        { id: 'takeaway_7', label: 'VAT 7%', categoryIds: ['food'], type: 'percent', rate: '7', conditions: { orderTypes: ['takeaway'] } as any },
      ],
    };
    const dineInTax = TaxEngine.calculate({ pack, country: 'DE', orderType: 'dine_in', transactionDate: '2026-01-01', lines: [{ lineId: '1', kind: 'item', unitPrice: '100', quantity: '1', taxBehavior: 'exclusive' }] });
    const takeawayTax = TaxEngine.calculate({ pack, country: 'DE', orderType: 'takeaway', transactionDate: '2026-01-01', lines: [{ lineId: '1', kind: 'item', unitPrice: '100', quantity: '1', taxBehavior: 'exclusive' }] });
    assert.equal(dineInTax.taxAmount, '19.00');
    assert.equal(takeawayTax.taxAmount, '7.00');

    console.log('✅ All real-world POS completeness tests passed!');
  } finally {
    server.close();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
