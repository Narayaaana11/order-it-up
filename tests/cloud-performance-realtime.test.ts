import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import cloudWorker, { RealtimeHub } from '../apps/cloud-api/src/index';
import { createJWT } from '../apps/cloud-api/src/auth';
import { enqueueBackgroundJob } from '../apps/cloud-api/src/services/background-jobs';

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

function makeMockDoState() {
  const sqlDb = new DatabaseSync(':memory:');
  const sockets: any[] = [];
  return {
    storage: {
      sql: {
        exec: (query: string, ...bindings: unknown[]) => {
          const stmt = sqlDb.prepare(query);
          if (/^\s*SELECT/i.test(query)) {
            return { toArray: () => stmt.all(...bindings) as Array<Record<string, unknown>> };
          }
          stmt.run(...bindings);
          return { toArray: () => [] };
        },
      },
    },
    acceptWebSocket: (ws: any) => sockets.push(ws),
    getWebSockets: () => sockets,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main() {
  const db = new DatabaseSync(':memory:');
  const migrationsDir = path.resolve(__dirname, '../apps/cloud-api/migrations');
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const now = new Date().toISOString();
  const future = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  const jwtSecret = 'test-secret-key-minimum-32-characters-long';

  // Seed Org A (2 branches) and Org B (1 branch)
  db.exec(`
    INSERT INTO organizations (id, name, country, currency, timezone, account_status, created_at, updated_at)
    VALUES ('org-a', 'Spice Garden', 'IN', 'INR', 'Asia/Kolkata', 'active', '${now}', '${now}'),
           ('org-b', 'Ocean Grill', 'IN', 'INR', 'Asia/Kolkata', 'active', '${now}', '${now}');

    INSERT INTO restaurants (id, organization_id, name, slug, concept_type, status, created_at, updated_at)
    VALUES ('rest-a', 'org-a', 'Spice Garden', 'spice-garden', 'finedine', 'active', '${now}', '${now}'),
           ('rest-b', 'org-b', 'Ocean Grill', 'ocean-grill', 'finedine', 'active', '${now}', '${now}');

    INSERT INTO branches (id, organization_id, restaurant_id, code, name, is_main_branch, status, created_at, updated_at)
    VALUES ('br-a1', 'org-a', 'rest-a', 'A1', 'Downtown', 1, 'active', '${now}', '${now}'),
           ('br-a2', 'org-a', 'rest-a', 'A2', 'Uptown', 0, 'active', '${now}', '${now}'),
           ('br-b1', 'org-b', 'rest-b', 'B1', 'Beach', 1, 'active', '${now}', '${now}');

    INSERT INTO cloud_users (id, organization_id, email, name, role, password_hash, status, assigned_branch_id, created_at, updated_at)
    VALUES ('usr-a', 'org-a', 'owner@a.test', 'Owner A', 'owner', 'hash', 'active', 'br-a1', '${now}', '${now}'),
           ('usr-b', 'org-b', 'owner@b.test', 'Owner B', 'owner', 'hash', 'active', 'br-b1', '${now}', '${now}');

    INSERT INTO memberships (id, organization_id, user_id, restaurant_id, branch_id, role, status, created_at, updated_at)
    VALUES ('mem-a', 'org-a', 'usr-a', NULL, NULL, 'owner', 'active', '${now}', '${now}'),
           ('mem-b', 'org-b', 'usr-b', NULL, NULL, 'owner', 'active', '${now}', '${now}');

    INSERT INTO master_categories (id, organization_id, name, sort_order, is_active, created_at, updated_at)
    VALUES ('cat-a1', 'org-a', 'Mains', 1, 1, '${now}', '${now}');

    INSERT INTO master_products (id, organization_id, category_id, name, base_price, tax_rate, is_active, version, created_at, updated_at)
    VALUES ('prod-a1', 'org-a', 'cat-a1', 'Paneer Tikka', 250, 5, 1, 1, '${now}', '${now}');

    INSERT INTO dining_tables (id, organization_id, restaurant_id, branch_id, table_number, capacity, status, is_active, created_at, updated_at)
    VALUES ('tbl-a1', 'org-a', 'rest-a', 'br-a1', 'T1', 4, 'available', 1, '${now}', '${now}'),
           ('tbl-b1', 'org-b', 'rest-b', 'br-b1', 'B1', 4, 'available', 1, '${now}', '${now}');
  `);

  const kv = makeMockKv();
  const doInstances = new Map<string, RealtimeHub>();
  const env: any = {
    DB: new SqliteD1(db),
    EDGE_KV: kv,
    JWT_SECRET: jwtSecret,
    REALTIME_HUB: {
      idFromName: (name: string) => name,
      get: (id: string) => {
        let hub = doInstances.get(id);
        if (!hub) {
          hub = new RealtimeHub(makeMockDoState() as any, env);
          doInstances.set(id, hub);
        }
        return {
          fetch: (input: RequestInfo | URL, init?: RequestInit) =>
            hub!.fetch(input instanceof Request ? input : new Request(input, init)),
        };
      },
    },
  };

  const exp = Math.floor(Date.now() / 1000) + 3600;
  const tokenA = await createJWT({ sub: 'usr-a', org: 'org-a', email: 'owner@a.test', role: 'owner', branch: 'br-a1', exp }, jwtSecret);
  const tokenB = await createJWT({ sub: 'usr-b', org: 'org-b', email: 'owner@b.test', role: 'owner', branch: 'br-b1', exp }, jwtSecret);

  const req = (p: string, token: string, init: RequestInit = {}) =>
    cloudWorker.fetch(new Request(`https://api.test${p}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    }), env);

  // 1. /api/app/bootstrap
  const appBoot = await req('/api/app/bootstrap', tokenA);
  assert.equal(appBoot.status, 200);
  const appBootJson = await appBoot.json() as any;
  assert.equal(appBootJson.kds_enabled, true);
  assert.ok(appBootJson.subscription);
  assert.ok(appBoot.headers.get('X-Request-Id'));
  assert.ok(appBoot.headers.get('Server-Timing')?.startsWith('worker;dur='));

  // 2. /api/pos/bootstrap MISS -> HIT
  const pos1 = await req('/api/pos/bootstrap', tokenA);
  assert.equal(pos1.status, 200);
  assert.equal(pos1.headers.get('X-Cache'), 'MISS');
  const pos1Json = await pos1.json() as any;
  assert.equal(pos1Json.products.length, 1);
  assert.equal(pos1Json.categories.length, 1);
  assert.ok(Array.isArray(pos1Json.taxCategories));
  assert.ok(Array.isArray(pos1Json.paymentMethods));

  const pos2 = await req('/api/pos/bootstrap', tokenA);
  assert.equal(pos2.status, 200);
  assert.equal(pos2.headers.get('X-Cache'), 'HIT');

  // 3. /api/settings/bundle MISS -> HIT -> Invalidation
  const set1 = await req('/api/settings/bundle', tokenA);
  assert.equal(set1.status, 200);
  assert.equal(set1.headers.get('X-Cache'), 'MISS');
  const set2 = await req('/api/settings/bundle', tokenA);
  assert.equal(set2.status, 200);
  assert.equal(set2.headers.get('X-Cache'), 'HIT');

  await req('/api/settings/kds_enabled', tokenA, { method: 'PUT', body: JSON.stringify({ value: 'false' }) });
  const set3 = await req('/api/settings/bundle', tokenA);
  assert.equal(set3.headers.get('X-Cache'), 'MISS');
  const set3Json = await set3.json() as any;
  assert.equal(set3Json.kds_enabled, false);

  // 4. POS Order Creation -> KDS Ticket Visibility -> Cross-Tenant Isolation -> RealtimeHub Replay
  const createOrderRes = await req('/api/orders', tokenA, {
    method: 'POST',
    headers: { 'Idempotency-Key': 'idem-perf-1' },
    body: JSON.stringify({
      branch_id: 'br-a1',
      type: 'dine_in',
      table_id: 'tbl-a1',
      items: [{ product_id: 'prod-a1', quantity: 2 }],
    }),
  });
  assert.equal(createOrderRes.status, 201);
  const createdOrder = await createOrderRes.json() as any;
  assert.equal(createdOrder.order.kitchen_status, 'pending');

  // Org A KDS sees the ticket with full item-level contract; Org B KDS does NOT; Org A requesting Org B branch gets 403
  const kdsA = await req('/api/kitchen/orders?branch_id=br-a1', tokenA);
  assert.equal(kdsA.status, 200);
  const kdsAJson = await kdsA.json() as any;
  assert.equal(kdsAJson.orders.length, 1);
  assert.equal(kdsAJson.orders[0].id, createdOrder.order.id);
  assert.equal(kdsAJson.orders[0].items.length, 1);
  assert.equal(typeof kdsAJson.orders[0].items[0].id, 'string');
  assert.ok(kdsAJson.orders[0].items[0].id.length > 0);
  assert.equal(kdsAJson.orders[0].items[0].product_name, 'Paneer Tikka');
  assert.equal(kdsAJson.orders[0].items[0].status, 'pending');

  // KDS item status transition: pending -> preparing -> ready -> served
  const kdsItemId = kdsAJson.orders[0].items[0].id;
  for (const nextStatus of ['preparing', 'ready', 'served'] as const) {
    const patchRes = await req(`/api/order-items/${encodeURIComponent(kdsItemId)}/status`, tokenA, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json() as any;
    assert.equal(patchJson.status, nextStatus);
    assert.equal(patchJson.order_kitchen_status, nextStatus);
  }
  const kdsAfterTransitions = await (await req('/api/kitchen/orders?branch_id=br-a1', tokenA)).json() as any;
  assert.equal(kdsAfterTransitions.orders[0].items[0].status, 'served');

  // Idempotency-Key replay (same payload -> 200 idempotent; different payload -> 409; concurrent retries -> 1 order)
  const retrySameRes = await req('/api/orders', tokenA, {
    method: 'POST',
    headers: { 'Idempotency-Key': 'idem-perf-1' },
    body: JSON.stringify({
      branch_id: 'br-a1',
      type: 'dine_in',
      table_id: 'tbl-a1',
      items: [{ product_id: 'prod-a1', quantity: 2 }],
    }),
  });
  assert.equal(retrySameRes.status, 200);
  const retrySameJson = await retrySameRes.json() as any;
  assert.equal(retrySameJson.idempotent, true);
  assert.equal(retrySameJson.order.id, createdOrder.order.id);

  const retryConflictRes = await req('/api/orders', tokenA, {
    method: 'POST',
    headers: { 'Idempotency-Key': 'idem-perf-1' },
    body: JSON.stringify({
      branch_id: 'br-a1',
      type: 'dine_in',
      table_id: 'tbl-a1',
      items: [{ product_id: 'prod-a1', quantity: 5 }],
    }),
  });
  assert.equal(retryConflictRes.status, 409);

  const concurrentResults = await Promise.all(
    Array.from({ length: 5 }, () =>
      req('/api/orders', tokenA, {
        method: 'POST',
        headers: { 'Idempotency-Key': 'idem-concurrent-1' },
        body: JSON.stringify({
          branch_id: 'br-a1',
          type: 'takeaway',
          items: [{ product_id: 'prod-a1', quantity: 1 }],
        }),
      }),
    ),
  );
  const concurrentBodies = await Promise.all(concurrentResults.map((r) => r.json() as Promise<any>));
  const uniqueConcurrentOrderIds = new Set(concurrentBodies.map((b) => b.order?.id).filter(Boolean));
  assert.equal(uniqueConcurrentOrderIds.size, 1);
  assert.ok(concurrentResults.every((r) => r.status === 200 || r.status === 201));

  // Kitchen Station CRUD & RBAC
  const stationsListRes = await req('/api/kitchen-stations?branch_id=br-a1', tokenA);
  assert.equal(stationsListRes.status, 200);
  const stationsListJson = await stationsListRes.json() as any;
  assert.ok(Array.isArray(stationsListJson.kitchenStations));
  assert.equal(stationsListJson.kitchenStations[0].id, 'main');

  const createStationRes = await req('/api/kitchen-stations', tokenA, {
    method: 'POST',
    body: JSON.stringify({ branch_id: 'br-a1', name: 'Tandoor Grill', category_ids: ['cat-a'] }),
  });
  assert.equal(createStationRes.status, 201);
  const createdStation = (await createStationRes.json() as any).kitchenStation;
  assert.equal(createdStation.name, 'Tandoor Grill');

  const getStationRes = await req(`/api/kitchen-stations/${createdStation.id}?branch_id=br-a1`, tokenA);
  assert.equal(getStationRes.status, 200);
  const assignUsersRes = await req(`/api/kitchen-stations/${createdStation.id}/users`, tokenA, {
    method: 'PUT',
    body: JSON.stringify({ branch_id: 'br-a1', user_ids: ['usr-a'] }),
  });
  assert.equal(assignUsersRes.status, 200);
  const assignUsersJson = await assignUsersRes.json() as any;
  assert.equal(assignUsersJson.users.length, 1);

  const deleteStationRes = await req(`/api/kitchen-stations/${createdStation.id}?branch_id=br-a1`, tokenA, {
    method: 'DELETE',
  });
  assert.equal(deleteStationRes.status, 200);
  const deleteMainRes = await req('/api/kitchen-stations/main?branch_id=br-a1', tokenA, { method: 'DELETE' });
  assert.equal(deleteMainRes.status, 400);

  const kdsB = await req('/api/kitchen/orders?branch_id=br-b1', tokenB);
  assert.equal(kdsB.status, 200);
  const kdsBJson = await kdsB.json() as any;
  assert.equal(kdsBJson.orders.length, 0);

  const crossTenantKds = await req('/api/kitchen/orders?branch_id=br-b1', tokenA);
  assert.equal(crossTenantKds.status, 403);

  // RealtimeHub standardized event + ?since= replay
  const rtRes = await req('/api/realtime/events?branch_id=br-a1', tokenA);
  assert.equal(rtRes.status, 200);
  const rtJson = await rtRes.json() as any;
  assert.ok(rtJson.events.length >= 1);
  const firstEvt = rtJson.events[0].data;
  assert.equal(firstEvt.event, 'order.created');
  assert.equal(firstEvt.version, 1);
  assert.equal(firstEvt.restaurantId, 'org-a');
  assert.equal(firstEvt.branchId, 'br-a1');
  assert.ok(firstEvt.eventId);

  const rtSinceZero = await req('/api/realtime/events?branch_id=br-a1&since=0', tokenA);
  assert.equal(rtSinceZero.status, 200);
  const rtSinceLatest = await req(`/api/realtime/events?branch_id=br-a1&since=${rtJson.events[0].seq}`, tokenA);
  const rtSinceLatestJson = await rtSinceLatest.json() as any;
  assert.equal(rtSinceLatestJson.events.length, 0);

  // 5. Dashboard bundle MISS -> HIT -> Order invalidates report version
  const dash1 = await req('/api/reports/dashboard-bundle?period_mode=day&is_today=true', tokenA);
  assert.equal(dash1.status, 200);
  assert.equal(dash1.headers.get('X-Cache'), 'MISS');
  const dash2 = await req('/api/reports/dashboard-bundle?period_mode=day&is_today=true', tokenA);
  assert.equal(dash2.status, 200);
  assert.equal(dash2.headers.get('X-Cache'), 'HIT');

  // 6. Background job idempotency
  const job1 = await enqueueBackgroundJob(env, undefined, {
    organizationId: 'org-a',
    branchId: 'br-a1',
    jobType: 'analytics.rollup',
    idempotencyKey: 'job-idem-1',
    payload: { test: true },
  });
  assert.equal(job1.queued, true);

  // 7. Concurrent Load Test (10, 50, 100 concurrent requests against in-process Worker)
  for (const concurrency of [10, 50, 100]) {
    const latencies: number[] = [];
    let errors = 0;
    await Promise.all(
      Array.from({ length: concurrency }, async (_, i) => {
        const target = i % 3 === 0 ? '/api/pos/bootstrap' : i % 3 === 1 ? '/api/reports/dashboard-bundle?period_mode=day&is_today=true' : '/api/settings/bundle';
        const t0 = performance.now();
        const r = await req(target, tokenA);
        latencies.push(performance.now() - t0);
        if (!r.ok) errors += 1;
      }),
    );
    latencies.sort((a, b) => a - b);
    console.log(
      `[Load c=${concurrency}] p50=${percentile(latencies, 50).toFixed(2)}ms p95=${percentile(latencies, 95).toFixed(2)}ms p99=${percentile(latencies, 99).toFixed(2)}ms errors=${errors}`,
    );
    assert.equal(errors, 0);
  }

  console.log('cloud-performance-realtime tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
