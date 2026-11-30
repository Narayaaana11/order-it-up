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
    INSERT OR IGNORE INTO dining_tables (id, organization_id, restaurant_id, branch_id, table_number, capacity, status, is_active, created_at, updated_at)
    VALUES ('demo-table-1', ?, ?, ?, 'T-01', 4, 'available', 1, ?, ?),
           ('demo-table-2', ?, ?, ?, 'T-02', 2, 'available', 1, ?, ?),
           ('demo-table-3', ?, ?, ?, 'T-03', 6, 'available', 1, ?, ?)
  `).bind(
    orgId, restId, mainBranchId, now, now,
    orgId, restId, mainBranchId, now, now,
    orgId, restId, mainBranchId, now, now,
  ).run();

  return { seededUsers: DEMO_ROLE_USERS.length };
}
