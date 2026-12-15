import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import cloudWorker from '../apps/cloud-api/src/index';
import { createJWT } from '../apps/cloud-api/src/auth';
import { getCachedJson, putCachedJson, invalidateBranchMenuCache, qrMenuCacheKey } from '../apps/cloud-api/src/edge-cache';

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}
  prepare(sql: string) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    let boundParams: unknown[] = [];
    const statement: any = {
      bind: (...params: unknown[]) => { boundParams = params; return statement; },
      first: async () => this.db.prepare(normalized).get(...boundParams) || null,
      all: async () => ({ results: this.db.prepare(normalized).all(...boundParams) }),
      run: async () => {
        const result = this.db.prepare(normalized).run(...boundParams);
        return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
      },
    };
    return statement;
  }
  async batch(statements: any[]) {
    const results: any[] = [];
    this.db.exec('BEGIN');
    try {
      for (const s of statements) results.push(await s.run());
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return results;
  }
}

function makeMockKv() {
  const store = new Map<string, string>();
  return {
    get: async (key: string, type?: string) => {
      const raw = store.get(key);
      if (raw === undefined) return null;
      return type === 'json' ? JSON.parse(raw) : raw;
    },
    put: async (key: string, value: string) => { store.set(key, value); },
    delete: async (key: string) => { store.delete(key); },
  };
}

function makeMockR2() {
  const objects = new Map<string, { body: Uint8Array; contentType?: string }>();
  return {
    put: async (key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      objects.set(key, { body: bytes, contentType: opts?.httpMetadata?.contentType });
    },
    get: async (key: string) => {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        body: entry.body,
        httpEtag: '"mock-etag"',
        writeHttpMetadata: (h: Headers) => {
          if (entry.contentType) h.set('content-type', entry.contentType);
        },
      };
    },
    delete: async (key: string) => { objects.delete(key); },
    list: async ({ prefix = '' }: { prefix?: string } = {}) => ({
      objects: [...objects.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, v]) => ({
          key,
          size: v.body.byteLength,
          etag: 'mock-etag',
          uploaded: new Date(),
          httpMetadata: { contentType: v.contentType },
        })),
    }),
  };
}

async function run() {
  const rawDb = new DatabaseSync(':memory:');
  const migrations = path.resolve(__dirname, '../apps/cloud-api/migrations');
  for (const file of fs.readdirSync(migrations).filter((n) => n.endsWith('.sql')).sort()) {
    rawDb.exec(fs.readFileSync(path.join(migrations, file), 'utf8'));
  }

  const now = new Date().toISOString();
  const orgId = 'org-test-storage';
  const branchId = 'branch-test-storage';
  const userId = 'user-test-storage';
  const secret = 'test-secret-for-storage-and-realtime-32-chars';

  rawDb.prepare(`INSERT INTO organizations (id, name, currency, country, timezone, created_at, updated_at) VALUES (?, 'Test Org', 'INR', 'IN', 'Asia/Kolkata', ?, ?)`)
    .run(orgId, now, now);
  rawDb.prepare(`INSERT INTO restaurants (id, organization_id, name, slug, concept_type, status, created_at, updated_at) VALUES ('rest-1', ?, 'Test Rest', 'test-rest', 'finedine', 'active', ?, ?)`)
    .run(orgId, now, now);
  rawDb.prepare(`INSERT INTO branches (id, organization_id, restaurant_id, code, name, is_main_branch, status, created_at, updated_at) VALUES (?, ?, 'rest-1', 'B1', 'Main', 1, 'active', ?, ?)`)
    .run(branchId, orgId, now, now);
  rawDb.prepare(`INSERT INTO cloud_users (id, organization_id, email, password_hash, name, role, status, created_at, updated_at) VALUES (?, ?, 'owner@test.local', 'hash', 'Owner', 'owner', 'active', ?, ?)`)
    .run(userId, orgId, now, now);
  rawDb.prepare(`INSERT INTO memberships (id, organization_id, user_id, restaurant_id, branch_id, role, status, created_at, updated_at) VALUES ('mem-1', ?, ?, NULL, NULL, 'owner', 'active', ?, ?)`)
    .run(orgId, userId, now, now);

  const token = await createJWT({ sub: userId, email: 'owner@test.local', org: orgId, role: 'owner', exp: Math.floor(Date.now() / 1000) + 3600 }, secret);
  const db = new SqliteD1(rawDb);

  // 1. Test KV Edge Cache helper
  const kv = makeMockKv();
  const mockEnv: any = { DB: db, EDGE_KV: kv, JWT_SECRET: secret };
  const key = qrMenuCacheKey(orgId, branchId);
  await putCachedJson(mockEnv, key, { categories: [{ id: 'c1' }], products: [] });
  const hit = await getCachedJson<{ categories: { id: string }[] }>(mockEnv, key);
  assert.equal(hit?.categories[0]?.id, 'c1');
  await invalidateBranchMenuCache(mockEnv, orgId, branchId);
  assert.equal(await getCachedJson(mockEnv, key), null);

  // 2. Test /api/health reports active bindings
  const healthRes = await cloudWorker.fetch(new Request('https://api.example/api/health'), mockEnv);
  const healthJson = await healthRes.json() as any;
  assert.equal(healthJson.bindings.d1, true);
  assert.equal(healthJson.bindings.kv, true);
  assert.equal(healthJson.bindings.r2, false);

  // 3. Test unbound R2 returns 503
  const unboundRes = await cloudWorker.fetch(
    new Request('https://api.example/api/storage/list', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    mockEnv,
  );
  assert.equal(unboundRes.status, 503);

  // 4. Test bound R2 upload, list, get, org-isolation, delete
  const r2Env: any = { ...mockEnv, MEDIA_BUCKET: makeMockR2() };
  const uploadRes = await cloudWorker.fetch(
    new Request('https://api.example/api/storage/upload?kind=backups', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'oiu-backup.db',
      },
      body: new Uint8Array([1, 2, 3, 4]),
    }),
    r2Env,
  );
  assert.equal(uploadRes.status, 201);
  const uploaded = await uploadRes.json() as any;
  assert.ok(uploaded.key.startsWith(`${orgId}/backups/`));

  const listRes = await cloudWorker.fetch(
    new Request('https://api.example/api/storage/list?kind=backups', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    r2Env,
  );
  const listJson = await listRes.json() as any;
  assert.equal(listJson.objects.length, 1);

  const forbiddenGet = await cloudWorker.fetch(
    new Request(`https://api.example/api/storage/file/${encodeURIComponent('other-org/backups/secret.db')}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    r2Env,
  );
  assert.equal(forbiddenGet.status, 403);

  const getRes = await cloudWorker.fetch(
    new Request(`https://api.example/api/storage/file/${encodeURIComponent(uploaded.key)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    r2Env,
  );
  assert.equal(getRes.status, 200);
  assert.equal((await getRes.arrayBuffer()).byteLength, 4);

  const delRes = await cloudWorker.fetch(
    new Request(`https://api.example/api/storage/file/${encodeURIComponent(uploaded.key)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }),
    r2Env,
  );
  assert.equal(delRes.status, 200);

  // 5. Test /api/realtime/events unbound returns 503
  const rtUnbound = await cloudWorker.fetch(
    new Request(`https://api.example/api/realtime/events?branch_id=${branchId}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    r2Env,
  );
  assert.equal(rtUnbound.status, 503);

  // 6. Test /api/pos/bootstrap returns business, settings, categories, products, tables in one request
  const bootRes = await cloudWorker.fetch(
    new Request(`https://api.example/api/pos/bootstrap?branch_id=${branchId}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    r2Env,
  );
  assert.equal(bootRes.status, 200);
  const bootJson = await bootRes.json() as any;
  assert.ok(bootJson.business && typeof bootJson.business === 'object');
  assert.ok(bootJson.settings && typeof bootJson.settings === 'object');
  assert.ok(Array.isArray(bootJson.categories));
  assert.ok(Array.isArray(bootJson.products));
  assert.ok(Array.isArray(bootJson.tables));

  // 7. Test REALTIME_HUB receives broadcasts on order create, completed, and cancelled
  const broadcasts: any[] = [];
  const rtEnv: any = {
    ...r2Env,
    REALTIME_HUB: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (_url: string, init?: RequestInit) => {
          if (init?.body) {
            broadcasts.push(JSON.parse(String(init.body)));
          }
          return Response.json({ ok: true, delivered: 1 });
        },
      }),
    },
  };

  rawDb.exec(`INSERT OR IGNORE INTO master_products (id, organization_id, name, base_price, tax_rate, is_active, created_at, updated_at) VALUES ('prod-rt-1', '${orgId}', 'Masala Chai', 40, 5, 1, '2026-01-01', '2026-01-01')`);

  const createOrder1 = await cloudWorker.fetch(
    new Request('https://api.example/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: branchId,
        order_type: 'takeaway',
        items: [{ product_id: 'prod-rt-1', product_name: 'Masala Chai', quantity: 1, unit_price: 40 }],
      }),
    }),
    rtEnv,
  );
  assert.equal(createOrder1.status, 201);
  const order1Id = ((await createOrder1.json()) as any).order.id;

  const completeRes = await cloudWorker.fetch(
    new Request(`https://api.example/api/orders/${order1Id}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed', expected_version: 1 }),
    }),
    rtEnv,
  );
  assert.equal(completeRes.status, 200);

  const createOrder2 = await cloudWorker.fetch(
    new Request('https://api.example/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: branchId,
        order_type: 'takeaway',
        items: [{ product_id: 'prod-rt-1', product_name: 'Masala Chai', quantity: 1, unit_price: 40 }],
      }),
    }),
    rtEnv,
  );
  assert.equal(createOrder2.status, 201);
  const order2Id = ((await createOrder2.json()) as any).order.id;

  const cancelRes = await cloudWorker.fetch(
    new Request(`https://api.example/api/orders/${order2Id}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled', cancellation_reason: 'Customer changed mind', expected_version: 1 }),
    }),
    rtEnv,
  );
  assert.equal(cancelRes.status, 200);

  assert.ok(broadcasts.some((b) => b.type === 'order.created' && b.entityId === order1Id), `Expected order.created for ${order1Id}, got: ${JSON.stringify(broadcasts)}`);
  assert.ok(broadcasts.some((b) => b.type === 'order.updated' && b.entityId === order1Id && b.payload?.status === 'completed'), `Expected completed for ${order1Id}, got: ${JSON.stringify(broadcasts)}`);
  assert.ok(broadcasts.some((b) => b.type === 'order.updated' && b.entityId === order2Id && b.payload?.status === 'cancelled'), `Expected cancelled for ${order2Id}, got: ${JSON.stringify(broadcasts)}`);

  console.log('cloud-storage-realtime tests passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
