/**
 * Regression tests for Merchant UPI VPA validation in bills.ts:
 * - Missing merchant VPA fails closed (400 UPI_VPA_NOT_CONFIGURED, no orderitup@icici fallback)
 * - Invalid merchant VPA fails closed (400 UPI_VPA_INVALID)
 * - Valid merchant VPA generates dynamic UPI QR code
 */
const Module = require('node:module');
const originalLoad = Module._load;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oiu-upi-qr-test-'));
Module._load = function (req: string, parent: unknown, isMain: boolean) {
  if (req === 'electron') {
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  }
  return originalLoad.apply(this, arguments as any);
};

const { initDatabase, getDatabase, closeDatabase } = require('../main/db');
const { billRoutes: billsRouter } = require('../main/routes/bills');

async function run() {
  let passed = 0;
  let failed = 0;
  function check(cond: boolean, label: string) {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ ${label}`);
    }
  }

  try {
    initDatabase();
    const db = getDatabase();
    const ts = new Date().toISOString();
    const orderRes = db.prepare(
      `INSERT INTO orders (order_number, type, status, subtotal, tax_amount, discount_amount, total, created_at, updated_at)
       VALUES ('ORD-UPI-1', 'dine_in', 'open', 100, 5, 0, 105, ?, ?)`
    ).run(ts, ts);
    const billRes = db.prepare(
      `INSERT INTO bills (bill_number, order_id, subtotal, tax_amount, total, paid_amount, balance, payment_status, created_at, updated_at)
       VALUES ('BILL-UPI-1', ?, 100, 5, 105, 0, 105, 'unpaid', ?, ?)`
    ).run(Number(orderRes.lastInsertRowid), ts, ts);
    const billId = Number(billRes.lastInsertRowid);

    const app = express();
    app.use(express.json());
    app.use((req: any, _res: any, next: any) => {
      req.user = { id: 'owner-1', role: 'owner', name: 'Owner' };
      next();
    });
    app.use('/api/bills', billsRouter);

    // 1. Missing merchant VPA
    db.prepare(`DELETE FROM settings WHERE key IN ('upi_id', 'upi_vpa')`).run();
    const missingQr = await request(app).get(`/api/bills/${billId}/upi-qr`);
    check(missingQr.status === 400 && missingQr.body.code === 'UPI_VPA_NOT_CONFIGURED' && !missingQr.body.qr_data_url,
      'GET /api/bills/:id/upi-qr rejects missing VPA without falling back to orderitup@icici');

    const missingSlip = await request(app).post('/api/bills/qr-slip').send({ amount: 150 });
    check(missingSlip.status === 400 && missingSlip.body.code === 'UPI_VPA_NOT_CONFIGURED' && !missingSlip.body.qr_data_url,
      'POST /api/bills/qr-slip rejects missing VPA without falling back to orderitup@icici');

    // 2. Invalid merchant VPA
    db.prepare(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('upi_id', 'not-a-valid-vpa', ?)`).run(ts);
    const invalidQr = await request(app).get(`/api/bills/${billId}/upi-qr`);
    check(invalidQr.status === 400 && invalidQr.body.code === 'UPI_VPA_INVALID' && !invalidQr.body.qr_data_url,
      'GET /api/bills/:id/upi-qr rejects invalid VPA');

    const invalidSlip = await request(app).post('/api/bills/qr-slip').send({ amount: 150 });
    check(invalidSlip.status === 400 && invalidSlip.body.code === 'UPI_VPA_INVALID' && !invalidSlip.body.qr_data_url,
      'POST /api/bills/qr-slip rejects invalid VPA');

    // 3. Valid merchant VPA
    db.prepare(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('upi_id', 'bistro@okaxis', ?)`).run(ts);
    const validQr = await request(app).get(`/api/bills/${billId}/upi-qr`);
    check(
      validQr.status === 200 &&
      validQr.body.ok === true &&
      validQr.body.vpa === 'bistro@okaxis' &&
      String(validQr.body.upi_uri).includes('pa=bistro%40okaxis') &&
      String(validQr.body.qr_data_url).startsWith('data:image/png;base64,'),
      'GET /api/bills/:id/upi-qr generates QR for valid configured VPA'
    );

    const validSlip = await request(app).post('/api/bills/qr-slip').send({ amount: 150 });
    check(
      validSlip.status === 200 &&
      validSlip.body.ok === true &&
      validSlip.body.vpa === 'bistro@okaxis' &&
      String(validSlip.body.qr_data_url).startsWith('data:image/png;base64,'),
      'POST /api/bills/qr-slip generates QR for valid configured VPA'
    );

    closeDatabase();
    console.log(`\nUPI QR Validation: ${passed}/${passed + failed} passed`);
    if (failed > 0) process.exit(1);
  } finally {
    try { fs.rmSync(testDir, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
