import { hashPassword } from './auth';
import type { Env } from './routes/pairing';

export interface DemoRoleSpec {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'manager' | 'accountant' | 'cashier' | 'server' | 'chef' | 'delivery' | 'customer';
  password?: string;
  orgWide: boolean;
}

export const DEMO_PASSWORD = 'DemoPass@123';

export const DEMO_ROLE_USERS: DemoRoleSpec[] = [
  // Landing instant-login accounts
  { id: 'demo-user-owner', email: 'demo.owner@orderitup.in', name: 'Priya Sharma (Owner)', role: 'owner', orgWide: true },
  { id: 'demo-user-manager', email: 'demo.manager@orderitup.in', name: 'Arjun Verma (Manager)', role: 'manager', orgWide: false },
  { id: 'demo-user-accountant', email: 'demo.accountant@orderitup.in', name: 'Kavita Rao (Accountant)', role: 'accountant', orgWide: true },
  { id: 'demo-user-cashier', email: 'demo.cashier@orderitup.in', name: 'Rohit Singh (Cashier)', role: 'cashier', orgWide: false },
  { id: 'demo-user-waiter', email: 'demo.waiter@orderitup.in', name: 'Aman Kapoor (Waiter)', role: 'server', orgWide: false },
  { id: 'demo-user-chef', email: 'demo.chef@orderitup.in', name: 'Chef Marco (Kitchen)', role: 'chef', orgWide: false },
  { id: 'demo-user-driver', email: 'demo.driver@orderitup.in', name: 'Vikram Rider (Delivery)', role: 'delivery', orgWide: false },
  // Desktop-ui TEST_ACCOUNTS (Sign In Instantly cards)
  { id: 'ui-user-superadmin', email: 'superadmin@orderitup.com', name: 'Super Administrator', role: 'owner', password: 'superadmin12345', orgWide: true },
  { id: 'ui-user-centraladmin', email: 'centraladmin@orderitup.com', name: 'Central Platform Admin', role: 'owner', password: 'centraladmin12345', orgWide: true },
  { id: 'ui-user-finance', email: 'finance@orderitup.com', name: 'Finance Operator', role: 'accountant', password: 'finance12345', orgWide: true },
  { id: 'ui-user-support', email: 'support@orderitup.com', name: 'Support Operator', role: 'manager', password: 'support12345', orgWide: true },
  { id: 'ui-user-auditor', email: 'auditor@orderitup.com', name: 'Platform Auditor', role: 'accountant', password: 'auditor12345', orgWide: true },
  { id: 'ui-user-owner', email: 'admin@orderitup.com', name: 'Store Owner / SaaS HQ', role: 'owner', password: 'admin12345', orgWide: true },
  { id: 'ui-user-manager', email: 'manager@orderitup.com', name: 'Operations Manager', role: 'manager', password: 'manager12345', orgWide: false },
  { id: 'ui-user-branch-mgr', email: 'whitefield_wht349@orderitup.test', name: 'Whitefield Outlet Manager', role: 'manager', password: 'manager12345', orgWide: false },
  { id: 'ui-user-accountant', email: 'accountant@orderitup.com', name: 'Head Accountant', role: 'accountant', password: 'accountant12345', orgWide: true },
  { id: 'ui-user-cashier', email: 'cashier@orderitup.com', name: 'Front Counter Cashier', role: 'cashier', password: 'cashier12345', orgWide: false },
  { id: 'ui-user-waiter', email: 'waiter@orderitup.com', name: 'Head Waiter / Floor Server', role: 'server', password: 'waiter12345', orgWide: false },
  { id: 'ui-user-chef', email: 'chef@orderitup.com', name: 'Kitchen Chef / Station Lead', role: 'chef', password: 'chef12345', orgWide: false },
  { id: 'ui-user-delivery', email: 'driver@orderitup.com', name: 'Delivery Driver', role: 'delivery', password: 'driver12345', orgWide: false },
  { id: 'ui-user-customer', email: 'customer@orderitup.com', name: 'Guest / QR Diner', role: 'customer', password: 'customer12345', orgWide: false },
];

export async function seedDemoUsersAndWorkspace(db: Env['DB']): Promise<{ seededUsers: number }> {
  const now = new Date().toISOString();
  const orgId = 'org-tastecraft-demo';
  const restId = 'rest-tastecraft-flagship';
  const mainBranchId = 'br-main-connaught';
  const franchiseBranchId = 'br-franchise-gurugram';

  await db.prepare(`
    INSERT OR IGNORE INTO organizations (id, name, legal_name, tax_number, currency, country, timezone, account_status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).bind(orgId, 'TasteCraft Hospitality Group', 'TasteCraft F&B Pvt Ltd', '07AAAAA0000A1Z5', 'INR', 'IN', 'Asia/Kolkata', now, now).run();

  await db.prepare(`
    INSERT OR IGNORE INTO restaurants (id, organization_id, name, slug, concept_type, status, created_at, updated_at)
    VALUES (?, ?, 'TasteCraft Dining', 'tastecraft-dining', 'finedine', 'active', ?, ?)
  `).bind(restId, orgId, now, now).run();

  await db.prepare(`
    INSERT OR IGNORE INTO branches (id, organization_id, restaurant_id, code, name, is_main_branch, address, phone, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, 'Block C, Connaught Place, New Delhi', '+91 98765 43210', 'active', ?, ?),
           (?, ?, ?, ?, ?, 0, 'Cyber Hub, DLF Phase 2, Gurugram', '+91 98765 12345', 'active', ?, ?)
  `).bind(
    mainBranchId, orgId, restId, 'BR-01', 'Connaught Place (Main)', now, now,
    franchiseBranchId, orgId, restId, 'BR-02', 'Gurugram CyberHub (Franchise)', now, now,
  ).run();

  const futureEnd = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare(`
    INSERT OR IGNORE INTO organization_subscriptions (
      id, organization_id, plan_code, status, billing_cycle, currency, amount_minor,
      trial_ends_at, current_period_start, current_period_end, created_at, updated_at
    ) VALUES (?, ?, 'enterprise', 'active', 'yearly', 'INR', 3999000, ?, ?, ?, ?, ?)
  `).bind('sub-tastecraft-demo', orgId, futureEnd, now, futureEnd, now, now).run();

  const defaultPassHash = await hashPassword(DEMO_PASSWORD);
  const hashCache = new Map<string, string>([[DEMO_PASSWORD, defaultPassHash]]);
  for (const spec of DEMO_ROLE_USERS) {
    const plain = spec.password || DEMO_PASSWORD;
    let passHash = hashCache.get(plain);
    if (!passHash) {
      passHash = await hashPassword(plain);
      hashCache.set(plain, passHash);
    }
    await db.prepare(`
      INSERT OR IGNORE INTO cloud_users (id, organization_id, email, password_hash, name, role, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).bind(spec.id, orgId, spec.email, passHash, spec.name, spec.role, now, now).run();

    await db.prepare(`
      INSERT OR IGNORE INTO memberships (id, organization_id, user_id, restaurant_id, branch_id, role, status, created_at, updated_at)
      SELECT ?, organization_id, id, ?, ?, ?, 'active', ?, ?
      FROM cloud_users
      WHERE email = ?
    `).bind(
      `mem-${spec.id}`,
      spec.orgWide ? null : restId,
      spec.orgWide ? null : mainBranchId,
      spec.role,
      now,
      now,
      spec.email,
    ).run();
  }

  await db.prepare(`
    INSERT OR IGNORE INTO master_categories (id, organization_id, name, sort_order, is_active, created_at, updated_at)
    VALUES ('demo-cat-mains', ?, 'Signature Mains', 1, 1, ?, ?),
           ('demo-cat-drinks', ?, 'Artisanal Beverages', 2, 1, ?, ?)
  `).bind(orgId, now, now, orgId, now, now).run();

  await db.prepare(`
    INSERT OR IGNORE INTO master_products (id, organization_id, category_id, name, sku, base_price, tax_rate, is_active, version, created_at, updated_at)
    VALUES ('demo-prod-paneer', ?, 'demo-cat-mains', 'Paneer Tikka Butter Masala', 'MAIN-01', 340, 5, 1, 1, ?, ?),
           ('demo-prod-pizza', ?, 'demo-cat-mains', 'Woodfired Truffle Pizza', 'MAIN-02', 490, 5, 1, 1, ?, ?),
           ('demo-prod-brew', ?, 'demo-cat-drinks', 'Iced Hazelnut Cold Brew', 'DRK-01', 220, 5, 1, 1, ?, ?)
  `).bind(orgId, now, now, orgId, now, now, orgId, now, now).run();

  await db.prepare(`
    INSERT OR IGNORE INTO dining_tables (id, organization_id, restaurant_id, branch_id, table_number, capacity, status, current_order_id, is_active, created_at, updated_at)
    VALUES ('demo-table-1', ?, ?, ?, 'T-01', 4, 'occupied', 'demo-ord-1003', 1, ?, ?),
           ('demo-table-2', ?, ?, ?, 'T-02', 2, 'available', NULL, 1, ?, ?),
           ('demo-table-3', ?, ?, ?, 'T-03', 6, 'available', NULL, 1, ?, ?),
           ('demo-table-4', ?, ?, ?, 'T-04', 4, 'reserved', NULL, 1, ?, ?)
  `).bind(
    orgId, restId, mainBranchId, now, now,
    orgId, restId, mainBranchId, now, now,
    orgId, restId, mainBranchId, now, now,
    orgId, restId, mainBranchId, now, now,
  ).run();

  const today = now.slice(0, 10);

  // Sample customers
  await db.prepare(`
    INSERT OR IGNORE INTO customers (id, organization_id, name, phone, phone_digits, email, notes, is_active, created_at, updated_at)
    VALUES ('demo-cust-1', ?, 'Rohan Mehta', '+91 98111 22334', '919811122334', 'rohan.mehta@example.invalid', 'Prefers extra spicy', 1, ?, ?),
           ('demo-cust-2', ?, 'Ananya Iyer', '+91 98222 33445', '919822233445', 'ananya.iyer@example.invalid', 'Regular espresso guest', 1, ?, ?)
  `).bind(orgId, now, now, orgId, now, now).run();

  // Sample orders (completed + active)
  await db.prepare(`
    INSERT OR IGNORE INTO synced_orders (
      id, organization_id, restaurant_id, branch_id, order_number, order_type, status, kitchen_status, payment_status,
      subtotal, tax_total, discount_total, grand_total, payment_method, table_id, table_number, customer_name, ordered_at, synced_at, updated_at
    ) VALUES
      ('demo-ord-1001', ?, ?, ?, 'ORD-1001', 'dine_in', 'completed', 'served', 'paid', 1200, 60, 0, 1260, 'upi', 'demo-table-2', 'T-02', 'Rohan Mehta', ?, ?, ?),
      ('demo-ord-1002', ?, ?, ?, 'ORD-1002', 'takeaway', 'completed', 'served', 'paid', 560, 28, 0, 588, 'cash', NULL, NULL, 'Ananya Iyer', ?, ?, ?),
      ('demo-ord-1003', ?, ?, ?, 'ORD-1003', 'dine_in', 'active', 'preparing', 'unpaid', 930, 46.5, 0, 976.5, 'cash', 'demo-table-1', 'T-01', 'Walk-in Guest', ?, ?, ?),
      ('demo-ord-1004', ?, ?, ?, 'ORD-1004', 'delivery', 'active', 'ready', 'unpaid', 680, 34, 0, 714, 'cash', NULL, NULL, 'Karan Malhotra', ?, ?, ?),
      ('demo-ord-1005', ?, ?, ?, 'ORD-1005', 'dine_in', 'completed', 'served', 'paid', 980, 49, 0, 1029, 'card', NULL, 'G-01', 'Neha Kapoor', ?, ?, ?)
  `).bind(
    orgId, restId, mainBranchId, now, now, now,
    orgId, restId, mainBranchId, now, now, now,
    orgId, restId, mainBranchId, now, now, now,
    orgId, restId, mainBranchId, now, now, now,
    orgId, restId, franchiseBranchId, now, now, now,
  ).run();

  await db.prepare(`
    INSERT OR IGNORE INTO synced_order_items (
      id, order_id, branch_id, restaurant_id, product_id, product_name, quantity, unit_price, subtotal, tax_amount, discount_amount, kitchen_status, ordered_at, updated_at
    ) VALUES
      ('demo-oi-1', 'demo-ord-1001', ?, ?, 'demo-prod-pizza', 'Woodfired Truffle Pizza', 2, 490, 980, 49, 0, 'served', ?, ?),
      ('demo-oi-2', 'demo-ord-1001', ?, ?, 'demo-prod-brew', 'Iced Hazelnut Cold Brew', 1, 220, 220, 11, 0, 'served', ?, ?),
      ('demo-oi-3', 'demo-ord-1002', ?, ?, 'demo-prod-paneer', 'Paneer Tikka Butter Masala', 1, 340, 340, 17, 0, 'served', ?, ?),
      ('demo-oi-4', 'demo-ord-1002', ?, ?, 'demo-prod-brew', 'Iced Hazelnut Cold Brew', 1, 220, 220, 11, 0, 'served', ?, ?),
      ('demo-oi-5', 'demo-ord-1003', ?, ?, 'demo-prod-pizza', 'Woodfired Truffle Pizza', 1, 490, 490, 24.5, 0, 'preparing', ?, ?),
      ('demo-oi-6', 'demo-ord-1003', ?, ?, 'demo-prod-brew', 'Iced Hazelnut Cold Brew', 2, 220, 440, 22, 0, 'preparing', ?, ?),
      ('demo-oi-7', 'demo-ord-1004', ?, ?, 'demo-prod-paneer', 'Paneer Tikka Butter Masala', 2, 340, 680, 34, 0, 'ready', ?, ?),
      ('demo-oi-8', 'demo-ord-1005', ?, ?, 'demo-prod-pizza', 'Woodfired Truffle Pizza', 2, 490, 980, 49, 0, 'served', ?, ?)
  `).bind(
    mainBranchId, restId, now, now,
    mainBranchId, restId, now, now,
    mainBranchId, restId, now, now,
    mainBranchId, restId, now, now,
    mainBranchId, restId, now, now,
    mainBranchId, restId, now, now,
    mainBranchId, restId, now, now,
    franchiseBranchId, restId, now, now,
  ).run();

  await db.prepare(`
    INSERT OR IGNORE INTO customer_payments (
      id, organization_id, restaurant_id, branch_id, order_id, payment_method, amount, currency, status, verification_method, cashier_name, created_at, updated_at
    ) VALUES
      ('demo-pay-1', ?, ?, ?, 'demo-ord-1001', 'upi', 1260, 'INR', 'completed', 'manual_cashier_confirmed', 'Rohit Singh (Cashier)', ?, ?),
      ('demo-pay-2', ?, ?, ?, 'demo-ord-1002', 'cash', 588, 'INR', 'completed', 'cashier_collected', 'Rohit Singh (Cashier)', ?, ?),
      ('demo-pay-3', ?, ?, ?, 'demo-ord-1005', 'card', 1029, 'INR', 'completed', 'manual_cashier_confirmed', 'Store Manager', ?, ?)
  `).bind(
    orgId, restId, mainBranchId, now, now,
    orgId, restId, mainBranchId, now, now,
    orgId, restId, franchiseBranchId, now, now,
  ).run();

  await db.prepare(`
    INSERT OR IGNORE INTO kitchen_tickets (
      id, organization_id, restaurant_id, branch_id, order_id, ticket_number, station, status, items_json, created_at, updated_at
    ) VALUES
      ('demo-kot-1', ?, ?, ?, 'demo-ord-1003', 'KOT-103', 'main_kitchen', 'preparing', ?, ?, ?),
      ('demo-kot-2', ?, ?, ?, 'demo-ord-1004', 'KOT-104', 'main_kitchen', 'ready', ?, ?, ?)
  `).bind(
    orgId, restId, mainBranchId, JSON.stringify([{ name: 'Woodfired Truffle Pizza', quantity: 1 }, { name: 'Iced Hazelnut Cold Brew', quantity: 2 }]), now, now,
    orgId, restId, mainBranchId, JSON.stringify([{ name: 'Paneer Tikka Butter Masala', quantity: 2 }]), now, now,
  ).run();

  // Ingredients (with Truffle Oil intentionally low-stock)
  await db.prepare(`
    INSERT OR IGNORE INTO ingredients (id, organization_id, branch_id, name, unit, current_stock, minimum_stock, cost_per_unit, is_active, created_at, updated_at)
    VALUES ('demo-ing-paneer', ?, ?, 'Fresh Malai Paneer', 'kg', 18.5, 5, 360, 1, ?, ?),
           ('demo-ing-truffle', ?, ?, 'White Truffle Oil', 'liters', 1.2, 3, 2400, 1, ?, ?),
           ('demo-ing-beans', ?, ?, 'Arabica Espresso Beans', 'kg', 12, 4, 950, 1, ?, ?),
           ('demo-ing-cheese', ?, ?, 'Buffalo Mozzarella', 'kg', 9.5, 4, 520, 1, ?, ?)
  `).bind(
    orgId, mainBranchId, now, now,
    orgId, mainBranchId, now, now,
    orgId, mainBranchId, now, now,
    orgId, mainBranchId, now, now,
  ).run();

  // Inter-branch transfer
  await db.prepare(`
    INSERT OR IGNORE INTO inventory_transfers (id, organization_id, source_branch_id, dest_branch_id, status, items_json, requested_by, notes, created_at, updated_at)
    VALUES ('demo-tr-1', ?, ?, ?, 'pending', ?, 'Arjun Verma (Manager)', 'Weekly mozzarella & coffee stock replenishment', ?, ?)
  `).bind(
    orgId, mainBranchId, franchiseBranchId,
    JSON.stringify([{ name: 'Buffalo Mozzarella', qty: 4, unit: 'kg' }]),
    now, now,
  ).run();

  // Vendors, expense categories & expenses
  await db.prepare(`
    INSERT OR IGNORE INTO restaurant_vendors (id, organization_id, name, contact_person, phone, email, gstin, address, status, created_at, updated_at)
    VALUES ('demo-ven-1', ?, 'FreshFarm Dairy Co.', 'Suresh Yadav', '+91 98100 55443', 'orders@freshfarm.invalid', '07AABCF1234D1Z2', 'Okhla Phase 2, New Delhi', 'active', ?, ?),
           ('demo-ven-2', ?, 'Artisan Roasters India', 'Meera Nair', '+91 98450 77889', 'supply@artisanroast.invalid', '29AABCA5678E1Z9', 'Indiranagar, Bengaluru', 'active', ?, ?)
  `).bind(orgId, now, now, orgId, now, now).run();

  await db.prepare(`
    INSERT OR IGNORE INTO expense_categories (id, organization_id, name, description, is_active, created_at, updated_at)
    VALUES ('demo-expcat-1', ?, 'Raw Produce & Dairy', 'Daily kitchen ingredients', 1, ?, ?),
           ('demo-expcat-2', ?, 'Utilities & Packaging', 'Gas, electricity and takeaway boxes', 1, ?, ?)
  `).bind(orgId, now, now, orgId, now, now).run();

  await db.prepare(`
    INSERT OR IGNORE INTO expenses (id, organization_id, branch_id, category_id, vendor_id, amount, payment_method, description, expense_date, status, recorded_by_name, created_at, updated_at)
    VALUES ('demo-exp-1', ?, ?, 'demo-expcat-1', 'demo-ven-1', 4200, 'upi', 'Morning paneer & dairy delivery', ?, 'recorded', 'Arjun Verma (Manager)', ?, ?),
           ('demo-exp-2', ?, ?, 'demo-expcat-2', NULL, 850, 'cash', 'Takeaway kraft boxes restock', ?, 'recorded', 'Rohit Singh (Cashier)', ?, ?)
  `).bind(
    orgId, mainBranchId, today, now, now,
    orgId, mainBranchId, today, now, now,
  ).run();

  // Reservations
  await db.prepare(`
    INSERT OR IGNORE INTO reservations (id, organization_id, restaurant_id, branch_id, table_id, customer_name, customer_phone, guest_count, reservation_date, reservation_time, reserved_at, status, notes, created_at, updated_at)
    VALUES ('demo-res-1', ?, ?, ?, 'demo-table-4', 'Siddharth Kapoor', '+91 98112 99887', 4, ?, '20:00', ?, 'confirmed', 'Anniversary dinner', ?, ?)
  `).bind(orgId, restId, mainBranchId, today, `${today}T20:00:00.000Z`, now, now).run();

  // Delivery job
  await db.prepare(`
    INSERT OR IGNORE INTO delivery_jobs (id, organization_id, branch_id, order_id, status, address, landmark, customer_phone, driver_user_id, driver_name, eta_minutes, cod_amount, assigned_at, created_at, updated_at)
    VALUES ('demo-del-1', ?, ?, 'demo-ord-1004', 'assigned', 'B-14 Connaught Circus, New Delhi', 'Near Odeon Cinema', '+91 98711 44556', 'demo-user-driver', 'Vikram Rider (Delivery)', 18, 714, ?, ?, ?)
  `).bind(orgId, mainBranchId, now, now, now).run();

  // Sample cash closure
  await db.prepare(`
    INSERT OR IGNORE INTO synced_cash_closures (id, organization_id, branch_id, closure_date, opened_at, closed_at, opening_cash, cash_sales, card_sales, upi_sales, other_sales, expected_cash, actual_cash, variance, notes, closed_by, synced_at)
    VALUES ('demo-close-1', ?, ?, ?, ?, ?, 2000, 4800, 6200, 9400, 0, 6800, 6800, 0, 'All tenders reconciled', 'Rohit Singh (Cashier)', ?)
  `).bind(orgId, mainBranchId, today, now, now, now).run();

  return { seededUsers: DEMO_ROLE_USERS.length };
}
