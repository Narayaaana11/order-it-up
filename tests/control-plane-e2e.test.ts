import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');
import cloudWorker from '../apps/cloud-api/src/index';
import { hashPassword } from '../apps/cloud-api/src/auth';

const JWT_SECRET = 'ordinary-restaurant-jwt-secret-32-characters-minimum';
const PLATFORM_SECRET = 'separate-platform-admin-jwt-secret-32-characters-minimum';
const ADMIN_EMAIL = 'founder@orderitup.com';
const ADMIN_PASSWORD = 'FounderControlPlaneTestPassword!2026';

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.join(__dirname, '..', 'apps', 'cloud-api', 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    sqlite.exec(sql);
  }

  return {
    sqlite,
    prepare(sql: string) {
      let params: any[] = [];
      const stmt = sqlite.prepare(sql);
      const api: any = {
        bind(...values: any[]) {
          params = values.map((v) => (v === undefined ? null : v));
          return api;
        },
        async first<T = any>(): Promise<T | null> {
          const row = stmt.get(...params);
          return (row ?? null) as T | null;
        },
        async all<T = any>(): Promise<{ results: T[] }> {
          const rows = stmt.all(...params);
          return { results: rows as T[] };
        },
        async run() {
          const info = stmt.run(...params);
          return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
        },
      };
      return api;
    },
    async batch(statements: any[]) {
      const results: any[] = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) {
          results.push(await s.run());
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
      return results;
    },
  };
}

async function run() {
  const db = createSqliteD1();
  const adminPasswordHash = await hashPassword(ADMIN_PASSWORD);

  const env: any = {
    DB: db,
    JWT_SECRET,
    PLATFORM_ADMIN_EMAIL: ADMIN_EMAIL,
    PLATFORM_ADMIN_PASSWORD_HASH: adminPasswordHash,
    PLATFORM_ADMIN_JWT_SECRET: PLATFORM_SECRET,
    FRONTEND_ORIGIN: 'http://localhost:3005',
    RATE_LIMIT_PILOT_REQUEST_IP: '50',
    RATE_LIMIT_PILOT_REQUEST_EMAIL: '50',
  };

  async function req(urlPath: string, opts: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = {
      'CF-Connecting-IP': '127.0.0.10',
      ...(opts.headers || {}),
    };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    const request = new Request(`https://api.test${urlPath}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const response = await cloudWorker.fetch(request, env, { waitUntil() {}, passThroughOnException() {} } as any);
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  }

  // 1. Public pilot request validation & creation
  const badPilot = await req('/api/pilot-requests', {
    method: 'POST',
    body: {
      contact_name: 'Aarav',
      restaurant_name: 'Spice Garden',
      email: 'aarav@spice.in',
      country: 'India', // invalid, must be 2-letter ISO
      restaurant_type: 'qsr',
      outlet_count: 2,
      consent: true,
    },
  });
  assert.equal(badPilot.status, 400, 'Rejects non-ISO country');

  const noConsent = await req('/api/pilot-requests', {
    method: 'POST',
    body: {
      contact_name: 'Aarav',
      restaurant_name: 'Spice Garden',
      email: 'aarav@spice.in',
      country: 'IN',
      restaurant_type: 'qsr',
      outlet_count: 2,
      consent: false,
    },
  });
  assert.equal(noConsent.status, 400, 'Rejects missing consent');

  const idempotencyKey = 'pilot-req-idempotency-key-1234567890';
  const pilotPayload = {
    contact_name: 'Aarav Mehta',
    restaurant_name: 'Saffron & Hearth',
    email: 'aarav@saffronhearth.in',
    phone: '+91 98765 43210',
    city: 'Bengaluru',
    country: 'IN',
    restaurant_type: 'restaurant',
    outlet_count: 3,
    requested_features: ['kdsStations', 'merchantUpi', 'aiCopilot'],
    consent: true,
  };
  const createdPilot = await req('/api/pilot-requests', {
    method: 'POST',
    body: pilotPayload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  assert.equal(createdPilot.status, 201, 'Creates pilot request');
  const leadId = createdPilot.data?.request?.id;
  assert.ok(leadId, 'Returns created pilot request ID');

  const dupPilot = await req('/api/pilot-requests', {
    method: 'POST',
    body: pilotPayload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  assert.equal(dupPilot.status, 200, 'Idempotent retry returns 200');
  assert.equal(dupPilot.data?.request?.id, leadId, 'Idempotent retry returns same ID');

  // 2. Platform admin login (failed + succeeded)
  const badLogin = await req('/api/platform-admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: 'wrong-password' },
  });
  assert.equal(badLogin.status, 401, 'Rejects wrong admin password');

  const loginRes = await req('/api/platform-admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  assert.equal(loginRes.status, 200, 'Admin login succeeds');
  const adminToken = loginRes.data.token;
  assert.ok(adminToken, 'Returns admin JWT');

  // 3. CRM Lead listing & verification of canonical fields
  const leadsRes = await req('/api/platform-admin/pilot-requests?limit=100', { token: adminToken });
  assert.equal(leadsRes.status, 200);
  const lead = leadsRes.data.requests.find((r: any) => r.id === leadId);
  assert.ok(lead, 'New lead appears in CRM list');
  assert.equal(lead.outlet_count, 3, 'Preserves outlet_count');
  assert.deepEqual(JSON.parse(lead.requested_features_json), ['kdsStations', 'merchantUpi', 'aiCopilot'], 'Preserves requested_features_json');

  // 4. Qualify & Approve lead + generate/revoke/regenerate invitation
  const qualifyRes = await req(`/api/platform-admin/pilot-requests/${leadId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'reviewing', admin_notes: 'Verified 3 outlets in Bengaluru.', reason: 'Qualified lead after initial review.' },
  });
  assert.equal(qualifyRes.status, 200);

  const approveRes = await req(`/api/platform-admin/pilot-requests/${leadId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'approved', reason: 'Approved for 3-outlet pilot onboarding.' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.request.admin_notes, 'Verified 3 outlets in Bengaluru.', 'Preserves existing admin_notes when omitted');

  const invite1 = await req(`/api/platform-admin/pilot-requests/${leadId}/invitation`, {
    method: 'POST',
    token: adminToken,
  });
  assert.equal(invite1.status, 201);
  const token1 = invite1.data.invitation.token;
  assert.match(token1, /^[a-f0-9]{64}$/);

  const revokeRes = await req(`/api/platform-admin/pilot-requests/${leadId}/invitation`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(revokeRes.status, 200);

  const redeemRevoked = await req('/api/pilot-invitations/redeem', {
    method: 'POST',
    body: { token: token1, password: 'OwnerPassword123!', timezone: 'America/New_York' },
  });
  assert.equal(redeemRevoked.status, 410, 'Revoked invitation cannot be redeemed');

  const invite2 = await req(`/api/platform-admin/pilot-requests/${leadId}/invitation`, {
    method: 'POST',
    token: adminToken,
  });
  assert.equal(invite2.status, 201);
  const token2 = invite2.data.invitation.token;

  // 5. Redeem invitation with custom IANA timezone & verify owner login
  const redeemBadTz = await req('/api/pilot-invitations/redeem', {
    method: 'POST',
    body: { token: token2, password: 'OwnerPassword123!', timezone: 'Invalid/Zone' },
  });
  assert.equal(redeemBadTz.status, 400, 'Rejects invalid IANA timezone');

  const redeemOk = await req('/api/pilot-invitations/redeem', {
    method: 'POST',
    body: { token: token2, password: 'OwnerPassword123!', timezone: 'America/New_York' },
  });
  assert.equal(redeemOk.status, 201, 'Invitation redemption provisions tenant');
  const orgId = redeemOk.data.tenant.id;
  assert.equal(redeemOk.data.tenant.timezone, 'America/New_York', 'Preserves selected timezone');

  const redeemTwice = await req('/api/pilot-invitations/redeem', {
    method: 'POST',
    body: { token: token2, password: 'OwnerPassword123!', timezone: 'America/New_York' },
  });
  assert.equal(redeemTwice.status, 410, 'Prevents second redemption of one-time token');

  const ownerLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'aarav@saffronhearth.in', password: 'OwnerPassword123!' },
  });
  assert.equal(ownerLogin.status, 200, 'Provisioned owner can log in');

  // 6. Tenant management (suspend blocks owner login, reactivate restores it) & impersonation
  const suspendRes = await req(`/api/platform-admin/tenants/${orgId}/account-status`, {
    method: 'PATCH',
    token: adminToken,
    body: { account_status: 'suspended', reason: 'Testing suspension enforcement.' },
  });
  assert.equal(suspendRes.status, 200);

  const suspendedLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'aarav@saffronhearth.in', password: 'OwnerPassword123!' },
  });
  assert.equal(suspendedLogin.status, 403, 'Suspended tenant owner login is blocked');

  const reactivateRes = await req(`/api/platform-admin/tenants/${orgId}/account-status`, {
    method: 'PATCH',
    token: adminToken,
    body: { account_status: 'active', reason: 'Testing reactivation enforcement.' },
  });
  assert.equal(reactivateRes.status, 200);

  const impRes = await req(`/api/platform-admin/tenants/${orgId}/impersonate`, {
    method: 'POST',
    token: adminToken,
  });
  assert.equal(impRes.status, 200);
  assert.ok(impRes.data.audit_id, 'Impersonation creates audit ID');

  // 7. Feature catalog toggle, Quotes (server-computed), Team RBAC, Terminals, Overview, Audit Log
  const toggleRes = await req('/api/platform-admin/feature-catalog/kdsStations', {
    method: 'PATCH',
    token: adminToken,
    body: { monthly_price_minor: 29900, is_active: false, reason: 'Temporarily disabling kdsStations for test.' },
  });
  assert.equal(toggleRes.status, 200);
  assert.equal(toggleRes.data.feature.isActive, false);

  const quoteCreate = await req('/api/platform-admin/quotes', {
    method: 'POST',
    token: adminToken,
    body: {
      target_name: 'Saffron & Hearth',
      billing_cycle: 'yearly',
      outlets: 3,
      discount_pct: 10,
      modules: ['kdsStations', 'merchantUpi'],
      monthly_total_minor: 1, // ignored by server-authoritative calculation
      yearly_total_minor: 1,
    },
  });
  assert.equal(quoteCreate.status, 201);

  const quotesList = await req('/api/platform-admin/quotes', { token: adminToken });
  assert.equal(quotesList.status, 200);
  assert.equal(quotesList.data.quotes.length, 1);
  // (49900 + 29900 + 29900) * 3 * 0.9 = 296190
  assert.equal(quotesList.data.quotes[0].monthly_total_minor, 296190, 'Quote total is computed server-side');

  const teamBadRole = await req('/api/platform-admin/team', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Ops', email: 'ops@orderitup.com', role: 'HackerRole' },
  });
  assert.equal(teamBadRole.status, 400, 'Rejects invalid team role');

  const teamInvite = await req('/api/platform-admin/team', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Ops Lead', email: 'ops@orderitup.com', role: 'Operations Lead' },
  });
  assert.equal(teamInvite.status, 201);

  const teamDup = await req('/api/platform-admin/team', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Ops Lead', email: 'ops@orderitup.com', role: 'Operations Lead' },
  });
  assert.equal(teamDup.status, 409, 'Rejects duplicate team member email');

  const terminalsRes = await req('/api/platform-admin/terminals', { token: adminToken });
  assert.equal(terminalsRes.status, 200);
  assert.ok(Array.isArray(terminalsRes.data.terminals));

  const overviewRes = await req('/api/platform-admin/overview', { token: adminToken });
  assert.equal(overviewRes.status, 200);
  assert.equal(overviewRes.data.tenants.total, 1);
  assert.ok(Array.isArray(overviewRes.data.last_30_days.daily_series));

  const auditRes = await req('/api/platform-admin/audit-logs?limit=50', { token: adminToken });
  assert.equal(auditRes.status, 200);
  const actions = auditRes.data.logs.map((l: any) => l.action);
  assert.ok(actions.includes('platform_admin.login_failed'), 'Audit log records failed login');
  assert.ok(actions.includes('platform_admin.login_succeeded'), 'Audit log records successful login');
  assert.ok(actions.includes('pilot_access_request.invitation_created'), 'Audit log records invitation creation');
  assert.ok(actions.includes('pilot_access_request.invitation_revoked'), 'Audit log records invitation revocation');
  assert.ok(actions.includes('tenant.impersonation_started'), 'Audit log records impersonation');
  assert.ok(actions.includes('quote.generated'), 'Audit log records quote creation');

  // Ensure no plaintext invitation token or password leaked into audit logs
  const serializedAudit = JSON.stringify(auditRes.data.logs);
  assert.ok(!serializedAudit.includes(token1) && !serializedAudit.includes(token2), 'No plaintext invite tokens in audit log');
  assert.ok(!serializedAudit.includes(ADMIN_PASSWORD) && !serializedAudit.includes('OwnerPassword123!'), 'No passwords in audit log');

  console.log('ALL CONTROL PLANE E2E INTEGRATION TESTS PASSED!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
