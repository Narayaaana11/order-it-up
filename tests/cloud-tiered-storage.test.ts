import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  archiveColdOrdersForOrg,
  archiveR2Key,
  resolveArchiveStore,
  rollupDailySummariesForOrg,
} from '../apps/cloud-api/src/services/archive-tiering';
import { createS3ArchiveStore } from '../apps/cloud-api/src/services/s3-archive-client';
import { handleAnalyticsOverview } from '../apps/cloud-api/src/routes/analytics';
import { handleArchiveRequest } from '../apps/cloud-api/src/routes/archive';
import type { Env } from '../apps/cloud-api/src/routes/pairing';
import type { UserMembership } from '../apps/cloud-api/src/rbac';

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}
  prepare(sql: string) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    let boundParams: unknown[] = [];
    const statement: any = {
      bind: (...params: unknown[]) => {
        boundParams = params;
        return statement;
      },
      first: async () => this.db.prepare(normalized).get(...boundParams) || null,
      all: async () => ({ results: this.db.prepare(normalized).all(...boundParams) }),
      run: async () => {
        const result = this.db.prepare(normalized).run(...boundParams);
        return {
          success: true,
          meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
        };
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

function makeMockR2() {
  const objects = new Map<string, { body: Uint8Array; contentType?: string }>();
  return {
    objects,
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
    delete: async (key: string) => {
      objects.delete(key);
    },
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

function setupTestDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  const migDir = path.join(process.cwd(), 'apps', 'cloud-api', 'migrations');
  for (const file of ['0001_initial_schema.sql', '0004_restaurant_hierarchy_and_memberships.sql', '0028_tiered_summary_tables.sql']) {
    db.exec(fs.readFileSync(path.join(migDir, file), 'utf8'));
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO organizations (id, name, currency, country, timezone, created_at, updated_at)
     VALUES ('org-1', 'Naidu Gari Kunda Biryani', 'INR', 'IN', 'Asia/Kolkata', ?, ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO branches (id, organization_id, code, name, is_main_branch, status, created_at, updated_at)
     VALUES ('br-mdp', 'org-1', 'HYD-MDP-01', 'Madhapur Flagship', 1, 'active', ?, ?),
            ('br-vja', 'org-1', 'VJA-BNZ-06', 'Vijayawada Benz Circle', 0, 'active', ?, ?)`
  ).run(now, now, now, now);

  return db;
}

function insertOrder(
  db: DatabaseSync,
  opts: {
    id: string;
    branchId: string;
    orderNumber: string;
    total: number;
    paymentMethod: string;
    orderedAt: string;
    itemName: string;
    qty: number;
    status?: string;
  },
) {
  db.prepare(
    `INSERT INTO synced_orders (id, organization_id, branch_id, terminal_id, order_number, order_type, status, subtotal, tax_total, discount_total, grand_total, payment_method, ordered_at, synced_at)
     VALUES (?, 'org-1', ?, 'term-1', ?, 'dine_in', ?, ?, 0, 0, ?, ?, ?, ?)`
  ).run(opts.id, opts.branchId, opts.orderNumber, opts.status || 'completed', opts.total, opts.total, opts.paymentMethod, opts.orderedAt, opts.orderedAt);

  db.prepare(
    `INSERT INTO synced_order_items (id, order_id, branch_id, product_id, product_name, quantity, unit_price, subtotal, tax_amount, discount_amount, ordered_at)
     VALUES (?, ?, ?, 'prod-1', ?, ?, ?, ?, 0, 0, ?)`
  ).run(`item-${opts.id}`, opts.id, opts.branchId, opts.itemName, opts.qty, opts.total / opts.qty, opts.total, opts.orderedAt);
}

test('Hot/Cold Tiering: archives >90d orders to R2 .ndjson.gz, keeps D1 summaries & hot orders, and serves archive queries', async () => {
  const sqlite = setupTestDb();
  const d1 = new SqliteD1(sqlite) as unknown as D1Database;
  const r2 = makeMockR2();
  const env = { DB: d1, MEDIA_BUCKET: r2 as unknown as R2Bucket, JWT_SECRET: 'test-secret-32-chars-minimum-length' } as Env;

  // Cold orders (> 90 days ago, in 2024-06)
  insertOrder(sqlite, {
    id: 'ord-cold-1',
    branchId: 'br-mdp',
    orderNumber: 'ORD-2024-001',
    total: 520,
    paymentMethod: 'upi',
    orderedAt: '2024-06-15T12:30:00.000Z',
    itemName: 'Kunda Chicken Biryani',
    qty: 2,
  });
  insertOrder(sqlite, {
    id: 'ord-cold-2',
    branchId: 'br-mdp',
    orderNumber: 'ORD-2024-002',
    total: 350,
    paymentMethod: 'cash',
    orderedAt: '2024-06-15T14:00:00.000Z',
    itemName: 'Mutton Fry Piece Biryani',
    qty: 1,
  });
  // Cancelled cold order should be archived to R2 but excluded from revenue summaries
  insertOrder(sqlite, {
    id: 'ord-cold-cancel',
    branchId: 'br-mdp',
    orderNumber: 'ORD-2024-003',
    total: 999,
    paymentMethod: 'cash',
    orderedAt: '2024-06-15T15:00:00.000Z',
    itemName: 'Cancelled Item',
    qty: 1,
    status: 'cancelled',
  });

  // Hot order (today)
  const todayIso = new Date().toISOString();
  insertOrder(sqlite, {
    id: 'ord-hot-1',
    branchId: 'br-vja',
    orderNumber: 'ORD-TODAY-001',
    total: 400,
    paymentMethod: 'card',
    orderedAt: todayIso,
    itemName: 'Kunda Chicken Biryani',
    qty: 1,
  });

  // 1. Fail-safe check: without MEDIA_BUCKET, nothing is deleted
  const envNoR2 = { DB: d1, JWT_SECRET: 'test-secret-32-chars-minimum-length' } as Env;
  const skipped = await archiveColdOrdersForOrg(envNoR2, 'org-1', 90, 5);
  assert.equal(skipped.skippedReason, 'No archive object store configured (S3 or R2)');
  const countBefore = sqlite.prepare('SELECT COUNT(*) AS cnt FROM synced_orders').get() as { cnt: number };
  assert.equal(countBefore.cnt, 4);

  // 2. Run archival with R2 bound
  const result = await archiveColdOrdersForOrg(env, 'org-1', 90, 5);
  assert.equal(result.archivedMonths, 1);
  assert.equal(result.ordersArchived, 3);
  assert.equal(result.deletedOrders, 3);

  // Only the hot order remains in synced_orders
  const remaining = sqlite.prepare('SELECT id FROM synced_orders').all() as Array<{ id: string }>;
  assert.deepEqual(remaining.map((r) => r.id), ['ord-hot-1']);

  // R2 object exists for org-1 / 2024-06 / br-mdp
  const expectedKey = archiveR2Key('org-1', '2024-06', 'br-mdp');
  assert.ok(r2.objects.has(expectedKey));

  // 3. Analytics overview spanning 2024-01-01 to today still reflects ALL 1270 revenue (870 cold + 400 hot)
  const analyticsReq = new Request(
    `https://api.test/api/analytics/overview?from=2024-01-01T00:00:00.000Z&to=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`
  );
  const analyticsRes = await handleAnalyticsOverview(analyticsReq, env, 'org-1');
  assert.equal(analyticsRes.status, 200);
  const analyticsJson = (await analyticsRes.json()) as any;
  assert.equal(analyticsJson.total_revenue, 1270);
  assert.equal(analyticsJson.total_orders, 3);

  // 4. Archive API: list months + search JSON + export CSV + enforce branch RBAC
  const ownerMemberships: UserMembership[] = [
    { id: 'm1', user_id: 'u1', organization_id: 'org-1', restaurant_id: null, branch_id: null, role: 'owner', status: 'active' },
  ];
  const monthsRes = await handleArchiveRequest(
    new Request('https://api.test/api/orders/archive/months'),
    env,
    '/api/orders/archive/months',
    'GET',
    'org-1',
    ownerMemberships,
  );
  assert.equal(monthsRes?.status, 200);
  const monthsJson = (await monthsRes!.json()) as any;
  assert.equal(monthsJson.months.length, 1);
  assert.equal(monthsJson.months[0].archive_month, '2024-06');
  assert.equal(monthsJson.months[0].order_count, 3);

  const searchRes = await handleArchiveRequest(
    new Request('https://api.test/api/orders/archive?branch_id=br-mdp&month=2024-06&q=Mutton'),
    env,
    '/api/orders/archive',
    'GET',
    'org-1',
    ownerMemberships,
  );
  assert.equal(searchRes?.status, 200);
  const searchJson = (await searchRes!.json()) as any;
  assert.equal(searchJson.total, 1);
  assert.equal(searchJson.orders[0].order_number, 'ORD-2024-002');

  const csvRes = await handleArchiveRequest(
    new Request('https://api.test/api/orders/archive?branch_id=br-mdp&month=2024-06&format=csv'),
    env,
    '/api/orders/archive',
    'GET',
    'org-1',
    ownerMemberships,
  );
  assert.equal(csvRes?.status, 200);
  const csvText = await csvRes!.text();
  assert.ok(csvText.includes('ORD-2024-001'));
  assert.ok(csvText.includes('Kunda Chicken Biryani'));

  // Branch manager for br-vja cannot read br-mdp archive
  const vjaManager: UserMembership[] = [
    { id: 'm2', user_id: 'u2', organization_id: 'org-1', restaurant_id: null, branch_id: 'br-vja', role: 'manager', status: 'active' },
  ];
  const forbiddenRes = await handleArchiveRequest(
    new Request('https://api.test/api/orders/archive?branch_id=br-mdp&month=2024-06'),
    env,
    '/api/orders/archive',
    'GET',
    'org-1',
    vjaManager,
  );
  assert.equal(forbiddenRes?.status, 403);
});

test('Hot/Cold Tiering with AWS S3: signs SigV4 requests for orderitup bucket in ap-southeast-2 and keeps <90d in D1', async () => {
  const sqlite = setupTestDb();
  const d1 = new SqliteD1(sqlite) as unknown as D1Database;
  const s3Objects = new Map<string, Uint8Array>();
  const capturedRequests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    capturedRequests.push({ url, method, headers });

    const parsed = new URL(url);
    const key = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));

    if (method === 'GET') {
      const data = s3Objects.get(key);
      if (!data) return new Response('Not Found', { status: 404 });
      return new Response(data, { status: 200 });
    }
    if (method === 'PUT') {
      const buf = init?.body instanceof Uint8Array
        ? init.body
        : new Uint8Array(await new Response(init?.body).arrayBuffer());
      s3Objects.set(key, buf);
      return new Response(null, { status: 200 });
    }
    return new Response('Method Not Allowed', { status: 405 });
  }) as typeof fetch;

  const env = {
    DB: d1,
    JWT_SECRET: 'test-secret-32-chars-minimum-length',
    ARCHIVE_S3_BUCKET: 'orderitup',
    ARCHIVE_S3_REGION: 'ap-southeast-2',
    ARCHIVE_S3_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
    ARCHIVE_S3_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  } as Env;

  // Verify resolveArchiveStore selects S3 over empty R2
  assert.ok(resolveArchiveStore(env, mockFetch));

  // Cold order (> 90 days ago) and hot order (< 90 days ago)
  insertOrder(sqlite, {
    id: 'ord-s3-cold-1',
    branchId: 'br-mdp',
    orderNumber: 'ORD-S3-OLD',
    total: 750,
    paymentMethod: 'card',
    orderedAt: '2024-05-10T10:00:00.000Z',
    itemName: 'Mutton Dum Biryani',
    qty: 1,
  });

  const recentIso = new Date(Date.now() - 5 * 86_400_000).toISOString();
  insertOrder(sqlite, {
    id: 'ord-s3-hot-1',
    branchId: 'br-mdp',
    orderNumber: 'ORD-S3-NEW',
    total: 320,
    paymentMethod: 'cash',
    orderedAt: recentIso,
    itemName: 'Irani Chai',
    qty: 2,
  });

  // Exercise archiveColdOrdersForOrg with S3 store via global fetch stub
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    const res = await archiveColdOrdersForOrg(env, 'org-1', 90, 5);
    assert.equal(res.archivedMonths, 1);
    assert.equal(res.ordersArchived, 1);
    assert.equal(res.deletedOrders, 1);

    // Hot order remains in D1, cold order removed from D1
    const remaining = sqlite.prepare('SELECT id FROM synced_orders').all() as Array<{ id: string }>;
    assert.deepEqual(remaining.map((r) => r.id), ['ord-s3-hot-1']);

    // Verify SigV4 request targeted orderitup.s3.ap-southeast-2.amazonaws.com
    const putReq = capturedRequests.find((r) => r.method === 'PUT');
    assert.ok(putReq);
    assert.ok(putReq.url.startsWith('https://orderitup.s3.ap-southeast-2.amazonaws.com/org-1/archive/orders/2024-05/br-mdp.ndjson.gz'));
    assert.ok(putReq.headers['authorization']?.startsWith('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/'));
    assert.ok(putReq.headers['authorization']?.includes('/ap-southeast-2/s3/aws4_request'));
    assert.equal(putReq.headers['content-encoding'], 'gzip');

    // Verify reading archive back via handleArchiveRequest
    const ownerMemberships: UserMembership[] = [
      { id: 'm1', user_id: 'u1', organization_id: 'org-1', restaurant_id: null, branch_id: null, role: 'owner', status: 'active' },
    ];
    const getRes = await handleArchiveRequest(
      new Request('https://api.test/api/orders/archive?branch_id=br-mdp&month=2024-05'),
      env,
      '/api/orders/archive',
      'GET',
      'org-1',
      ownerMemberships,
    );
    assert.equal(getRes?.status, 200);
    const getJson = (await getRes!.json()) as any;
    assert.equal(getJson.total, 1);
    assert.equal(getJson.orders[0].order_number, 'ORD-S3-OLD');

    // Direct createS3ArchiveStore round-trip
    const directStore = createS3ArchiveStore(
      {
        bucket: 'orderitup',
        region: 'ap-southeast-2',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      },
      mockFetch,
    );
    assert.equal(await directStore.getBytes('missing/key.gz'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
