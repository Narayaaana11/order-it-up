#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

const DAYS = 30;
const ORDERS_PER_BRANCH_PER_DAY = 10;
const ORG_ID = 'org-ngkb-001';
const REST_ID = 'rest-ngkb-001';
const DB_PATH = path.resolve(process.cwd(), 'order-it-up.db');
const CLOUD_API_DIR = path.resolve(process.cwd(), 'apps', 'cloud-api');
const TMP_SQL_DIR = path.join(CLOUD_API_DIR, '.wrangler', 'tmp', 'seed-30d');

const BRANCHES = [
  { id: 'br-ngkb-ts-01', code: 'HYD-MDP-01', name: 'Hyderabad - Madhapur (Flagship)', slug: 'mdp', main: 1, addr: 'Plot 42, Hitech City Rd, Madhapur, Hyderabad, TS', mgr: 'Venkatesh Naidu', cash: 'Lakshmi Rao', wait: 'Karthik Goud', chef: 'Chef Praveen Reddy' },
  { id: 'br-ngkb-ts-02', code: 'HYD-KPHB-02', name: 'Hyderabad - Kukatpally (KPHB)', slug: 'kphb', main: 0, addr: 'Phase 3, KPHB Colony, Hyderabad, TS', mgr: 'Suresh Reddy', cash: 'Anitha Chowdary', wait: 'Nagaraju Varma', chef: 'Chef Sai Kiran Rao' },
  { id: 'br-ngkb-ts-03', code: 'HYD-JBL-03', name: 'Hyderabad - Jubilee Hills', slug: 'jbl', main: 0, addr: 'Road No 36, Jubilee Hills, Hyderabad, TS', mgr: 'Ramesh Rao', cash: 'Swathi Goud', wait: 'Praveen Sharma', chef: 'Chef Mahesh Chowdary' },
  { id: 'br-ngkb-ts-04', code: 'WGL-HNK-04', name: 'Warangal - Hanamkonda', slug: 'wgl', main: 0, addr: 'Nakkalagutta Main Rd, Hanamkonda, TS', mgr: 'Karthik Chowdary', cash: 'Divya Varma', wait: 'Sai Kiran Raju', chef: 'Chef Harish Goud' },
  { id: 'br-ngkb-ts-05', code: 'KRM-TWR-05', name: 'Karimnagar - Tower Circle', slug: 'krm', main: 0, addr: 'Tower Circle, Karimnagar, TS', mgr: 'Nagaraju Goud', cash: 'Kavitha Sharma', wait: 'Mahesh Babu', chef: 'Chef Chaitanya Varma' },
  { id: 'br-ngkb-ap-06', code: 'VJA-BNZ-06', name: 'Vijayawada - Benz Circle', slug: 'vja', main: 0, addr: 'MG Road, Benz Circle, Vijayawada, AP', mgr: 'Praveen Varma', cash: 'Sravani Raju', wait: 'Harish Kiran', chef: 'Chef Gopi Sharma' },
  { id: 'br-ngkb-ap-07', code: 'VIZ-MVP-07', name: 'Visakhapatnam - MVP Colony', slug: 'viz', main: 0, addr: 'Sector 5, MVP Colony, Visakhapatnam, AP', mgr: 'Sai Kiran Sharma', cash: 'Bhavani Babu', wait: 'Chaitanya Naidu', chef: 'Chef Srinivas Raju' },
  { id: 'br-ngkb-ap-08', code: 'TPT-ABR-08', name: 'Tirupati - Air Bypass Road', slug: 'tpt', main: 0, addr: 'Air Bypass Rd, Tirupati, AP', mgr: 'Mahesh Raju', cash: 'Keerthi Kiran', wait: 'Gopi Reddy', chef: 'Chef Manoj Babu' },
  { id: 'br-ngkb-ap-09', code: 'GNT-BRD-09', name: 'Guntur - Brodipet', slug: 'gnt', main: 0, addr: '4th Lane, Brodipet, Guntur, AP', mgr: 'Harish Babu', cash: 'Pallavi Naidu', wait: 'Srinivas Rao', chef: 'Chef Deepak Kiran' },
  { id: 'br-ngkb-ap-10', code: 'RJY-DNV-10', name: 'Rajahmundry - Danavaipeta', slug: 'rjy', main: 0, addr: 'Danavaipeta Park Rd, Rajahmundry, AP', mgr: 'Chaitanya Kiran', cash: 'Sandhya Reddy', wait: 'Manoj Chowdary', chef: 'Chef Vamsi Naidu' },
];

const CATEGORIES = [
  { id: 'cat-kunda', name: 'Kunda Biryanis', sort: 1 },
  { id: 'cat-pulao', name: 'Special Pulaos', sort: 2 },
  { id: 'cat-starters', name: 'Andhra Starters', sort: 3 },
  { id: 'cat-curries', name: 'Curries & Salan', sort: 4 },
  { id: 'cat-desserts', name: 'Desserts', sort: 5 },
  { id: 'cat-drinks', name: 'Beverages', sort: 6 },
];

const PRODUCTS = [
  { id: 'prod-01', cat: 'cat-kunda', name: 'Kunda Chicken Dum Biryani', price: 340, sku: 'NGKB-001' },
  { id: 'prod-02', cat: 'cat-kunda', name: 'Kunda Mutton Fry Piece Biryani', price: 460, sku: 'NGKB-002' },
  { id: 'prod-03', cat: 'cat-kunda', name: 'Gongura Chicken Kunda Biryani', price: 370, sku: 'NGKB-003' },
  { id: 'prod-04', cat: 'cat-kunda', name: 'Prawns Kunda Biryani', price: 490, sku: 'NGKB-004' },
  { id: 'prod-05', cat: 'cat-kunda', name: 'Paneer Kaju Kunda Biryani', price: 320, sku: 'NGKB-005' },
  { id: 'prod-06', cat: 'cat-pulao', name: 'Natu Kodi Pulao', price: 410, sku: 'NGKB-006' },
  { id: 'prod-07', cat: 'cat-pulao', name: 'Ulavacharu Chicken Pulao', price: 390, sku: 'NGKB-007' },
  { id: 'prod-08', cat: 'cat-pulao', name: 'Raju Gari Royyala Pulao', price: 510, sku: 'NGKB-008' },
  { id: 'prod-09', cat: 'cat-starters', name: 'Apollo Fish', price: 360, sku: 'NGKB-009' },
  { id: 'prod-10', cat: 'cat-starters', name: 'Kodi Vepudu (Andhra Fry)', price: 310, sku: 'NGKB-010' },
  { id: 'prod-11', cat: 'cat-starters', name: 'Chicken 65', price: 290, sku: 'NGKB-011' },
  { id: 'prod-12', cat: 'cat-starters', name: 'Chilli Paneer', price: 260, sku: 'NGKB-012' },
  { id: 'prod-13', cat: 'cat-curries', name: 'Mirchi Ka Salan', price: 90, sku: 'NGKB-013' },
  { id: 'prod-14', cat: 'cat-curries', name: 'Gongura Mutton Curry', price: 420, sku: 'NGKB-014' },
  { id: 'prod-15', cat: 'cat-desserts', name: 'Double Ka Meetha', price: 130, sku: 'NGKB-015' },
  { id: 'prod-16', cat: 'cat-desserts', name: 'Qubani Ka Meetha', price: 150, sku: 'NGKB-016' },
  { id: 'prod-17', cat: 'cat-drinks', name: 'Spiced Buttermilk (Majjiga)', price: 60, sku: 'NGKB-017' },
  { id: 'prod-18', cat: 'cat-drinks', name: 'Sweet Lassi', price: 90, sku: 'NGKB-018' },
  { id: 'prod-19', cat: 'cat-drinks', name: 'Nannari Sharbat', price: 80, sku: 'NGKB-019' },
  { id: 'prod-20', cat: 'cat-drinks', name: 'Mineral Water (1L)', price: 30, sku: 'NGKB-020' },
];

const CUSTOMERS = [
  { id: 'cust-01', name: 'Srinivas Rao', phone: '+919848011101' },
  { id: 'cust-02', name: 'Padmavathi Devi', phone: '+919848011102' },
  { id: 'cust-03', name: 'Harsha Vardhan', phone: '+919848011103' },
  { id: 'cust-04', name: 'Deepika Reddy', phone: '+919848011104' },
  { id: 'cust-05', name: 'Kiran Kumar', phone: '+919848011105' },
  { id: 'cust-06', name: 'Anjali Sharma', phone: '+919848011106' },
  { id: 'cust-07', name: 'Ravi Teja', phone: '+919848011107' },
  { id: 'cust-08', name: 'Meenakshi Naidu', phone: '+919848011108' },
  { id: 'cust-09', name: 'Prakash Varma', phone: '+919848011109' },
  { id: 'cust-10', name: 'Bhavani Prasad', phone: '+919848011110' },
];

function scryptHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$N=16384,r=8,p=1$${salt}$${derived}`;
}

function sqlVal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

// Deterministic PRNG so data is clean and repeatable
let rngState = 20261205;
function rand() {
  rngState = (rngState * 1664525 + 1013904223) >>> 0;
  return rngState / 4294967296;
}
function pick(arr) {
  return arr[Math.floor(rand() * arr.length)];
}

function buildUsers() {
  const pwByRole = {
    owner: 'NgkbOwner@2024!',
    manager: 'NgkbManager@2024!',
    accountant: 'NgkbManager@2024!',
    cashier: 'NgkbCashier@2024!',
    server: 'NgkbWaiter@2024!',
    chef: 'NgkbChef@2024!',
  };
  const bcryptCache = {};
  const scryptCache = {};
  for (const [role, pw] of Object.entries(pwByRole)) {
    bcryptCache[role] = bcrypt.hashSync(pw, 10);
    scryptCache[role] = scryptHash(pw);
  }

  const users = [
    { id: 'ngkb-usr-owner', name: 'Srikanth Naidu (Chain Owner)', email: 'owner@naidugarikundabiryani.in', role: 'owner', branchId: null },
    { id: 'ngkb-usr-ops', name: 'Rajeshwar Reddy (Regional Ops Manager)', email: 'ops@naidugarikundabiryani.in', role: 'manager', branchId: null },
    { id: 'ngkb-usr-acct', name: 'Madhavi Latha (Chain Accountant)', email: 'accountant@naidugarikundabiryani.in', role: 'accountant', branchId: null },
  ];

  for (const br of BRANCHES) {
    users.push(
      { id: `ngkb-usr-mgr-${br.slug}`, name: `${br.mgr} (${br.code} Manager)`, email: `manager.${br.slug}@naidugarikundabiryani.in`, role: 'manager', branchId: br.id },
      { id: `ngkb-usr-cash-${br.slug}`, name: `${br.cash} (${br.code} Cashier)`, email: `cashier.${br.slug}@naidugarikundabiryani.in`, role: 'cashier', branchId: br.id },
      { id: `ngkb-usr-wait-${br.slug}`, name: `${br.wait} (${br.code} Waiter)`, email: `waiter.${br.slug}@naidugarikundabiryani.in`, role: 'server', branchId: br.id },
      { id: `ngkb-usr-chef-${br.slug}`, name: `${br.chef} (${br.code} Chef)`, email: `chef.${br.slug}@naidugarikundabiryani.in`, role: 'chef', branchId: br.id },
    );
  }

  return users.map((u) => ({
    ...u,
    bcryptHash: bcryptCache[u.role],
    scryptHash: scryptCache[u.role],
  }));
}

function main() {
  const now = new Date();
  const nowIso = now.toISOString();
  const users = buildUsers();

  console.log(`[Seed] Opening local SQLite: ${DB_PATH}`);
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = OFF;');

  // Clear all transactional/tenant tables in local SQLite (keep country_packs, country_pack_versions, settings)
  const localClearTables = [
    'order_item_addons', 'order_items', 'bill_items', 'bills', 'refunds',
    'orders', 'held_orders', 'cash_drawer_movements', 'cash_drawer_sessions', 'cash_closures',
    'kitchen_stations', 'tables', 'product_branch_overrides', 'product_recipes', 'products', 'categories',
    'customers', 'users', 'branches', 'inventory_transactions', 'inventory_transfers',
    'purchase_order_items', 'purchase_orders', 'expenses', 'expense_categories', 'vendors',
    'table_reservations', 'table_waitlist', 'audit_log', 'cloud_sync_outbox',
  ];
  for (const t of localClearTables) {
    try { db.exec(`DELETE FROM ${t};`); } catch { /* ignore if optional */ }
  }

  // Update local store settings
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('restaurant_name', 'Naidu Gari Kunda Biryani')`).run();
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('business_name', 'Naidu Gari Kunda Biryani')`).run();
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('country', 'IN')`).run();
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('currency', 'INR')`).run();
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('timezone', 'Asia/Kolkata')`).run();

  // Insert local branches, users, categories, products, tables, stations, customers
  const insBranch = db.prepare(`INSERT INTO branches (id, restaurant_id, name, code, address, phone, manager_name, manager_email, is_main_branch, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`);
  for (const b of BRANCHES) {
    insBranch.run(b.id, REST_ID, b.name, b.code, b.addr, '+914023456789', b.mgr, `manager.${b.slug}@naidugarikundabiryani.in`, b.main, nowIso, nowIso);
  }

  const insUser = db.prepare(`INSERT INTO users (id, name, email, password, role, is_active, branch_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`);
  const localRoles = new Set(['owner', 'manager', 'cashier', 'server', 'chef']);
  for (const u of users) {
    const localRole = localRoles.has(u.role) ? u.role : 'manager';
    insUser.run(u.id, u.name, u.email, u.bcryptHash, localRole, u.branchId, nowIso, nowIso);
  }

  const insCat = db.prepare(`INSERT INTO categories (id, name, sort_order, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`);
  for (const c of CATEGORIES) {
    insCat.run(c.id, c.name, c.sort, nowIso, nowIso);
  }

  const insProd = db.prepare(`INSERT INTO products (id, category_id, name, price, cost, sku, tax_type, tax_rate, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'exclusive', 5, 1, ?, ?, ?)`);
  PRODUCTS.forEach((p, idx) => {
    insProd.run(p.id, p.cat, p.name, p.price, Math.round(p.price * 0.4), p.sku, idx + 1, nowIso, nowIso);
  });

  const insStation = db.prepare(`INSERT INTO kitchen_stations (id, name, is_active, sort_order, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)`);
  insStation.run('st-biryani', 'Kunda Dum Kitchen', 1, nowIso, nowIso);
  insStation.run('st-tandoor', 'Starters & Fry', 2, nowIso, nowIso);

  const insTable = db.prepare(`INSERT INTO tables (id, number, capacity, status, floor, section, kitchen_station_id, is_active, created_at, updated_at) VALUES (?, ?, 4, 'available', 'Ground', 'Main Hall', 'st-biryani', 1, ?, ?)`);
  for (let i = 1; i <= 10; i++) {
    insTable.run(`tbl-${i}`, `T-${i}`, nowIso, nowIso);
  }

  const insCust = db.prepare(`INSERT INTO customers (id, name, phone, country_code, is_active, created_at, updated_at) VALUES (?, ?, ?, '+91', 1, ?, ?)`);
  for (const c of CUSTOMERS) {
    insCust.run(c.id, c.name, c.phone, nowIso, nowIso);
  }

  // Generate 30 days of orders across all 10 branches
  const cloudSql = [];
  cloudSql.push(`INSERT INTO organizations (id, name, legal_name, tax_number, currency, country, timezone, created_at, updated_at) VALUES (${sqlVal(ORG_ID)}, 'Naidu Gari Kunda Biryani', 'Naidu Gari Kunda Biryani Pvt Ltd', '36AABCN1234F1Z5', 'INR', 'IN', 'Asia/Kolkata', ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
  cloudSql.push(`INSERT INTO restaurants (id, organization_id, name, slug, country, currency, timezone, status, created_at, updated_at) VALUES (${sqlVal(REST_ID)}, ${sqlVal(ORG_ID)}, 'Naidu Gari Kunda Biryani', 'naidu-gari-kunda-biryani', 'IN', 'INR', 'Asia/Kolkata', 'active', ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
  cloudSql.push(`INSERT INTO organization_subscriptions (id, organization_id, plan_code, status, current_period_start, current_period_end, created_at, updated_at) VALUES ('sub-ngkb-001', ${sqlVal(ORG_ID)}, 'enterprise', 'active', ${sqlVal(nowIso)}, '2028-12-31T23:59:59.000Z', ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);

  for (const b of BRANCHES) {
    cloudSql.push(`INSERT INTO branches (id, organization_id, restaurant_id, code, name, is_main_branch, address, phone, email, status, created_at, updated_at) VALUES (${sqlVal(b.id)}, ${sqlVal(ORG_ID)}, ${sqlVal(REST_ID)}, ${sqlVal(b.code)}, ${sqlVal(b.name)}, ${b.main}, ${sqlVal(b.addr)}, '+914023456789', ${sqlVal(`manager.${b.slug}@naidugarikundabiryani.in`)}, 'active', ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
    for (let t = 1; t <= 4; t++) {
      cloudSql.push(`INSERT INTO dining_tables (id, organization_id, branch_id, table_number, capacity, status, is_active, created_at, updated_at) VALUES (${sqlVal(`dt-${b.slug}-${t}`)}, ${sqlVal(ORG_ID)}, ${sqlVal(b.id)}, ${sqlVal(`T-${t}`)}, 4, 'available', 1, ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
    }
  }

  for (const u of users) {
    cloudSql.push(`INSERT INTO cloud_users (id, organization_id, email, password_hash, name, role, assigned_branch_id, status, created_at, updated_at) VALUES (${sqlVal(u.id)}, ${sqlVal(ORG_ID)}, ${sqlVal(u.email)}, ${sqlVal(u.scryptHash)}, ${sqlVal(u.name)}, ${sqlVal(u.role)}, ${sqlVal(u.branchId)}, 'active', ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
    cloudSql.push(`INSERT INTO memberships (id, user_id, organization_id, restaurant_id, branch_id, role, status, created_at, updated_at) VALUES (${sqlVal(`mem-${u.id}`)}, ${sqlVal(u.id)}, ${sqlVal(ORG_ID)}, ${sqlVal(REST_ID)}, ${sqlVal(u.branchId)}, ${sqlVal(u.role)}, 'active', ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
  }

  for (const c of CATEGORIES) {
    cloudSql.push(`INSERT INTO master_categories (id, organization_id, name, sort_order, is_active, created_at, updated_at) VALUES (${sqlVal(c.id)}, ${sqlVal(ORG_ID)}, ${sqlVal(c.name)}, ${c.sort}, 1, ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
  }
  for (const p of PRODUCTS) {
    cloudSql.push(`INSERT INTO master_products (id, organization_id, category_id, name, sku, base_price, tax_rate, is_active, version, created_at, updated_at) VALUES (${sqlVal(p.id)}, ${sqlVal(ORG_ID)}, ${sqlVal(p.cat)}, ${sqlVal(p.name)}, ${sqlVal(p.sku)}, ${p.price}, 5, 1, 1, ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
  }
  for (const c of CUSTOMERS) {
    cloudSql.push(`INSERT INTO customers (id, organization_id, name, phone, created_at, updated_at) VALUES (${sqlVal(c.id)}, ${sqlVal(ORG_ID)}, ${sqlVal(c.name)}, ${sqlVal(c.phone)}, ${sqlVal(nowIso)}, ${sqlVal(nowIso)});`);
  }

  const insLocalOrder = db.prepare(`INSERT INTO orders (order_number, table_id, customer_id, user_id, type, guest_count, status, subtotal, tax_amount, discount_amount, total, customer_name, customer_phone, completed_at, created_at, updated_at, branch_id) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`);
  const insLocalItem = db.prepare(`INSERT INTO order_items (order_id, product_id, product_name, product_sku, unit_price, quantity, subtotal, tax_amount, total, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'served', ?, ?)`);
  const insLocalBill = db.prepare(`INSERT INTO bills (bill_number, order_id, customer_id, subtotal, tax_amount, total, paid_amount, balance, payment_status, payment_details, paid_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'paid', ?, ?, ?, ?)`);
  const insLocalClosure = db.prepare(`INSERT INTO cash_closures (scope, business_date, period_start, period_end, opening_float_cents, expected_cash_cents, counted_cash_cents, variance_cents, gross_collected_cents, refunded_cents, net_collected_cents, bill_count, refund_count, payment_methods_json, z_number, closed_by, created_at, opened_at, closed_at) VALUES ('day', ?, ?, ?, 500000, ?, ?, 0, ?, 0, ?, ?, 0, ?, ?, 'ngkb-usr-owner', ?, ?, ?)`);

  const dailyBranchAgg = new Map();
  const dailyItemAgg = new Map();
  let totalOrders = 0;
  let totalItems = 0;

  db.exec('BEGIN;');
  for (let d = DAYS - 1; d >= 0; d--) {
    const dayDate = new Date(now.getTime() - d * 86_400_000);
    const ymd = dayDate.toISOString().slice(0, 10);
    let dayGrossAll = 0;
    let dayCashAll = 0;
    let dayUpiAll = 0;
    let dayCardAll = 0;
    let dayOrdersAll = 0;

    for (const br of BRANCHES) {
      let brCash = 0;
      let brUpi = 0;
      let brCard = 0;
      let brTotal = 0;

      for (let k = 1; k <= ORDERS_PER_BRANCH_PER_DAY; k++) {
        totalOrders += 1;
        dayOrdersAll += 1;
        const orderId = `ord-${ymd}-${br.slug}-${String(k).padStart(2, '0')}`;
        const orderNum = `NGKB-${br.slug.toUpperCase()}-${ymd.replace(/-/g, '')}-${String(k).padStart(3, '0')}`;
        const hour = 11 + Math.floor(rand() * 11); // 11:00 to 21:59
        const min = Math.floor(rand() * 60);
        const orderedAt = `${ymd}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00.000Z`;
        const orderType = pick(['dine_in', 'dine_in', 'takeaway', 'delivery']);
        const payMethod = pick(['upi', 'upi', 'cash', 'card']);
        const cust = pick(CUSTOMERS);

        const itemCount = 2 + Math.floor(rand() * 2); // 2-3 items per order
        let subtotal = 0;
        const chosenItems = [];
        for (let m = 0; m < itemCount; m++) {
          const prod = pick(PRODUCTS);
          const qty = 1 + (rand() > 0.75 ? 1 : 0);
          const lineSub = prod.price * qty;
          subtotal += lineSub;
          chosenItems.push({ prod, qty, lineSub });
        }
        const tax = Math.round(subtotal * 0.05 * 100) / 100;
        const grandTotal = Math.round((subtotal + tax) * 100) / 100;

        const localOrderRes = insLocalOrder.run(
          orderNum, orderType === 'dine_in' ? `tbl-${1 + (k % 10)}` : null,
          cust.id, `ngkb-usr-cash-${br.slug}`, orderType, 2,
          subtotal, tax, grandTotal, cust.name, cust.phone,
          orderedAt, orderedAt, orderedAt, br.id
        );
        const localOrderId = Number(localOrderRes.lastInsertRowid);

        insLocalBill.run(
          `INV-${orderNum}`, localOrderId, cust.id,
          subtotal, tax, grandTotal, grandTotal,
          JSON.stringify([{ method: payMethod, amount: grandTotal }]),
          orderedAt, orderedAt, orderedAt
        );

        cloudSql.push(
          `INSERT INTO synced_orders (id, organization_id, branch_id, terminal_id, order_number, order_type, status, subtotal, tax_total, discount_total, grand_total, payment_method, ordered_at, synced_at) VALUES (${sqlVal(orderId)}, ${sqlVal(ORG_ID)}, ${sqlVal(br.id)}, NULL, ${sqlVal(orderNum)}, ${sqlVal(orderType)}, 'completed', ${subtotal}, ${tax}, 0, ${grandTotal}, ${sqlVal(payMethod)}, ${sqlVal(orderedAt)}, ${sqlVal(orderedAt)});`
        );
        cloudSql.push(
          `INSERT INTO customer_payments (id, organization_id, branch_id, order_id, payment_method, amount, status, cashier_name, created_at) VALUES (${sqlVal(`pay-${orderId}`)}, ${sqlVal(ORG_ID)}, ${sqlVal(br.id)}, ${sqlVal(orderId)}, ${sqlVal(payMethod)}, ${grandTotal}, 'completed', ${sqlVal(br.cash)}, ${sqlVal(orderedAt)});`
        );

        chosenItems.forEach((ci, idx) => {
          totalItems += 1;
          const itemId = `oi-${orderId}-${idx + 1}`;
          const itemTax = Math.round(ci.lineSub * 0.05 * 100) / 100;
          const itemTotal = Math.round((ci.lineSub + itemTax) * 100) / 100;
          insLocalItem.run(localOrderId, ci.prod.id, ci.prod.name, ci.prod.sku, ci.prod.price, ci.qty, ci.lineSub, itemTax, itemTotal, orderedAt, orderedAt);

          cloudSql.push(
            `INSERT INTO synced_order_items (id, order_id, branch_id, product_id, product_name, quantity, unit_price, subtotal, tax_amount, discount_amount, ordered_at) VALUES (${sqlVal(itemId)}, ${sqlVal(orderId)}, ${sqlVal(br.id)}, ${sqlVal(ci.prod.id)}, ${sqlVal(ci.prod.name)}, ${ci.qty}, ${ci.prod.price}, ${ci.lineSub}, ${itemTax}, 0, ${sqlVal(orderedAt)});`
          );

          const diKey = `${br.id}::${ymd}::${ci.prod.name}`;
          const curItem = dailyItemAgg.get(diKey) || { branchId: br.id, date: ymd, productId: ci.prod.id, productName: ci.prod.name, qty: 0, rev: 0, orders: 0 };
          curItem.qty += ci.qty;
          curItem.rev += ci.lineSub;
          curItem.orders += 1;
          dailyItemAgg.set(diKey, curItem);
        });

        const dbKey = `${br.id}::${ymd}`;
        const curDay = dailyBranchAgg.get(dbKey) || { branchId: br.id, date: ymd, count: 0, total: 0, sub: 0, tax: 0, cash: 0, card: 0, upi: 0 };
        curDay.count += 1;
        curDay.total += grandTotal;
        curDay.sub += subtotal;
        curDay.tax += tax;
        if (payMethod === 'cash') curDay.cash += grandTotal;
        else if (payMethod === 'card') curDay.card += grandTotal;
        else curDay.upi += grandTotal;
        dailyBranchAgg.set(dbKey, curDay);

        brTotal += grandTotal;
        if (payMethod === 'cash') brCash += grandTotal;
        else if (payMethod === 'card') brCard += grandTotal;
        else brUpi += grandTotal;
      }

      const openAt = `${ymd}T05:30:00.000Z`;
      const closeAt = `${ymd}T17:30:00.000Z`;
      cloudSql.push(
        `INSERT INTO synced_cash_closures (id, organization_id, branch_id, closure_date, opened_at, closed_at, opening_cash, cash_sales, card_sales, upi_sales, other_sales, expected_cash, actual_cash, variance, notes, closed_by, synced_at) VALUES (${sqlVal(`cc-${ymd}-${br.slug}`)}, ${sqlVal(ORG_ID)}, ${sqlVal(br.id)}, ${sqlVal(ymd)}, ${sqlVal(openAt)}, ${sqlVal(closeAt)}, 5000, ${brCash.toFixed(2)}, ${brCard.toFixed(2)}, ${brUpi.toFixed(2)}, 0, ${(5000 + brCash).toFixed(2)}, ${(5000 + brCash).toFixed(2)}, 0, 'Daily EOD Closure', ${sqlVal(br.mgr)}, ${sqlVal(closeAt)});`
      );

      dayGrossAll += brTotal;
      dayCashAll += brCash;
      dayUpiAll += brUpi;
      dayCardAll += brCard;
    }

    const grossCents = Math.round(dayGrossAll * 100);
    const cashCents = Math.round(dayCashAll * 100);
    insLocalClosure.run(
      ymd, `${ymd}T00:00:00.000Z`, `${ymd}T23:59:59.000Z`,
      500000 + cashCents, 500000 + cashCents, grossCents, grossCents, dayOrdersAll,
      JSON.stringify([
        { method: 'upi', total_cents: Math.round(dayUpiAll * 100) },
        { method: 'cash', total_cents: cashCents },
        { method: 'card', total_cents: Math.round(dayCardAll * 100) },
      ]),
      DAYS - d, `${ymd}T23:30:00.000Z`, `${ymd}T05:30:00.000Z`, `${ymd}T23:30:00.000Z`
    );
  }
  db.exec('COMMIT;');
  db.exec('VACUUM;');
  db.close();

  for (const d of dailyBranchAgg.values()) {
    cloudSql.push(
      `INSERT INTO daily_branch_sales (organization_id, branch_id, business_date, order_count, total_sales, subtotal_total, tax_total, discount_total, cash_sales, card_sales, upi_sales, other_sales, updated_at) VALUES (${sqlVal(ORG_ID)}, ${sqlVal(d.branchId)}, ${sqlVal(d.date)}, ${d.count}, ${d.total.toFixed(2)}, ${d.sub.toFixed(2)}, ${d.tax.toFixed(2)}, 0, ${d.cash.toFixed(2)}, ${d.card.toFixed(2)}, ${d.upi.toFixed(2)}, 0, ${sqlVal(nowIso)});`
    );
  }
  for (const it of dailyItemAgg.values()) {
    cloudSql.push(
      `INSERT INTO daily_item_sales (organization_id, branch_id, business_date, product_id, product_name, quantity_sold, total_revenue, order_count, updated_at) VALUES (${sqlVal(ORG_ID)}, ${sqlVal(it.branchId)}, ${sqlVal(it.date)}, ${sqlVal(it.productId)}, ${sqlVal(it.productName)}, ${it.qty}, ${it.rev.toFixed(2)}, ${it.orders}, ${sqlVal(nowIso)});`
    );
  }

  console.log(`[Seed] Local SQLite seeded & vacuumed: ${totalOrders} orders, ${totalItems} items, ${users.length} users.`);

  // Write batched SQL files for remote D1
  fs.rmSync(TMP_SQL_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_SQL_DIR, { recursive: true });
  const BATCH_SIZE = 7000;
  const files = [];
  for (let i = 0; i < cloudSql.length; i += BATCH_SIZE) {
    const file = path.join(TMP_SQL_DIR, `batch_${String(files.length).padStart(3, '0')}.sql`);
    fs.writeFileSync(file, cloudSql.slice(i, i + BATCH_SIZE).join('\n'), 'utf8');
    files.push(file);
  }

  console.log(`[Seed] Applying ${files.length} SQL batches (${cloudSql.length} statements) to remote D1...`);
  for (const file of files) {
    console.log(`  Executing ${path.basename(file)}...`);
    execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['--prefix', CLOUD_API_DIR, 'wrangler', 'd1', 'execute', 'orderitup-d1-prod', '--remote', `--file=${file}`],
      { stdio: 'pipe', encoding: 'utf8', shell: process.platform === 'win32' }
    );
  }

  fs.rmSync(TMP_SQL_DIR, { recursive: true, force: true });
  console.log('[Seed] Remote D1 seeded successfully!');
}

main();
