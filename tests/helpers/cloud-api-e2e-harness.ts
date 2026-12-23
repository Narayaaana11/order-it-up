import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import worker from '../../apps/cloud-api/src/index';
import { createJWT, hashPassword, hashString } from '../../apps/cloud-api/src/auth';

export class D1SqliteAdapter {
  constructor(public readonly sqlite: Database.Database) {}

  prepare(sql: string) {
    const statement = this.sqlite.prepare(sql);
    let args: unknown[] = [];
    const adapter: any = {
      bind: (...values: unknown[]) => {
        args = values;
        return adapter;
      },
      first: async (column?: string) => {
        const row = statement.get(...args) as Record<string, unknown> | undefined;
        return column ? row?.[column] ?? null : row ?? null;
      },
      all: async () => ({ success: true, results: statement.all(...args) }),
      run: async () => {
        const result = statement.run(...args);
        return { success: true, meta: { changes: result.changes, last_row_id: result.lastInsertRowid } };
      },
      __run: () => statement.run(...args),
    };
    return adapter;
  }

  async batch(statements: any[]) {
    const execute = this.sqlite.transaction(() => statements.map((statement) => statement.__run()));
    return execute();
  }
}

export interface CloudApiHarnessHandle {
  url: string;
  port: number;
  sqlite: Database.Database;
  env: any;
  orgId: string;
  restaurantId: string;
  branchId: string;
  terminalId: string;
  terminalToken: string;
  revokedTerminalId: string;
  revokedTerminalToken: string;
  ownerEmail: string;
  ownerPassword: string;
  ownerJwt: string;
  setOutage: (enabled: boolean) => void;
  setForce500: (enabled: boolean) => void;
  close: () => Promise<void>;
}

export async function startCloudApiHarness(options: { port?: number } = {}): Promise<CloudApiHarnessHandle> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oiu-cloud-e2e-'));
  const sqlite = new Database(path.join(tempDir, 'cloud-e2e.db'));
  sqlite.pragma('foreign_keys = ON');

  const migrationsDir = path.join(process.cwd(), 'apps', 'cloud-api', 'migrations');
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => /^\d+_.*\.sql$/.test(file))
    .sort();
  for (const file of migrationFiles) {
    sqlite.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const nowIso = new Date().toISOString();
  const orgId = 'org-e2e-sync';
  const restaurantId = 'rest-e2e-sync';
  const branchId = 'branch-e2e-sync';
  const terminalId = 'term-e2e-active';
  const terminalToken = 'e2e-active-terminal-token-0001';
  const revokedTerminalId = 'term-e2e-revoked';
  const revokedTerminalToken = 'e2e-revoked-terminal-token-0002';
  const ownerId = 'user-e2e-owner';
  const ownerEmail = 'owner-e2e@orderitup.test';
  const ownerPassword = 'E2ePassword123!';
  const jwtSecret = 'e2e-cloud-api-jwt-secret-with-at-least-32-chars!';

  sqlite
    .prepare('INSERT INTO organizations (id, name, currency, country, timezone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(orgId, 'E2E Sync Bistro', 'USD', 'US', 'UTC', nowIso, nowIso);

  sqlite
    .prepare('INSERT INTO restaurants (id, organization_id, name, slug, concept_type, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(restaurantId, orgId, 'E2E Sync Bistro', 'e2e-sync-bistro', 'dine_in', 'active', nowIso, nowIso);

  sqlite
    .prepare('INSERT INTO branches (id, organization_id, restaurant_id, code, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(branchId, orgId, restaurantId, 'MAIN', 'Main Branch', 'active', nowIso, nowIso);

  const passwordHash = await hashPassword(ownerPassword);
  sqlite
    .prepare('INSERT INTO cloud_users (id, organization_id, email, name, password_hash, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(ownerId, orgId, ownerEmail, 'E2E Owner', passwordHash, 'owner', 'active', nowIso, nowIso);

  sqlite
    .prepare('INSERT INTO memberships (id, organization_id, user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('mem-e2e-owner', orgId, ownerId, 'owner', 'active', nowIso, nowIso);

  const activeTokenHash = await hashString(terminalToken);
  const revokedTokenHash = await hashString(revokedTerminalToken);

  sqlite
    .prepare('INSERT INTO terminals (id, organization_id, branch_id, terminal_name, terminal_token_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(terminalId, orgId, branchId, 'POS Terminal 1', activeTokenHash, 'active', nowIso);

  sqlite
    .prepare('INSERT INTO terminals (id, organization_id, branch_id, terminal_name, terminal_token_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(revokedTerminalId, orgId, branchId, 'POS Terminal Revoked', revokedTokenHash, 'revoked', nowIso);

  // Active subscription so plan-gated endpoints work
  const futureEnd = new Date(Date.now() + 365 * 86_400_000).toISOString();
  sqlite
    .prepare(
      `INSERT INTO organization_subscriptions (id, organization_id, plan_code, status, billing_cycle, currency, amount_minor, current_period_start, current_period_end, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('sub-e2e-1', orgId, 'pro', 'active', 'monthly', 'USD', 129900, nowIso, futureEnd, nowIso, nowIso);

  // Dining table & sample catalog
  sqlite
    .prepare(
      `INSERT INTO dining_tables (id, organization_id, restaurant_id, branch_id, table_number, capacity, status, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('table-e2e-1', orgId, restaurantId, branchId, 'T1', 4, 'available', 1, nowIso, nowIso);

  sqlite
    .prepare(
      `INSERT INTO master_categories (id, organization_id, name, sort_order, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('cat-e2e-mains', orgId, 'Mains', 1, 1, nowIso, nowIso);

  sqlite
    .prepare(
      `INSERT INTO master_products (id, organization_id, category_id, name, base_price, tax_rate, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('prod-e2e-burger', orgId, 'cat-e2e-mains', 'Classic Burger', 100, 10, 1, 1, nowIso, nowIso);

  sqlite
    .prepare(
      `INSERT INTO master_products (id, organization_id, category_id, name, base_price, tax_rate, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('prod-e2e-fries', orgId, 'cat-e2e-mains', 'Crispy Fries', 50, 10, 1, 1, nowIso, nowIso);

  const env: any = {
    DB: new D1SqliteAdapter(sqlite),
    JWT_SECRET: jwtSecret,
    PLATFORM_ADMIN_EMAIL: 'platform-admin@orderitup.test',
    PLATFORM_ADMIN_PASSWORD_HASH:
      'scrypt$N=16384,r=8,p=1$0123456789abcdef0123456789abcdef$0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    PLATFORM_ADMIN_JWT_SECRET: 'e2e-platform-admin-secret-with-at-least-32-bytes!',
    ENVIRONMENT: 'test',
    FRONTEND_ORIGIN: '*',
  };

  const ownerJwt = await createJWT(
    {
      sub: ownerId,
      org: orgId,
      role: 'owner',
      email: ownerEmail,
      exp: Math.floor(Date.now() / 1000) + 86400,
    },
    jwtSecret,
  );

  let outageEnabled = false;
  let force500Enabled = false;

  const server = http.createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBody = Buffer.concat(chunks);
      const reqUrl = req.url || '/';

      // E2E harness control plane (never part of production worker)
      if (reqUrl.startsWith('/__e2e__/')) {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        const bodyJson = rawBody.length > 0 ? JSON.parse(rawBody.toString('utf8')) : {};
        if (reqUrl === '/__e2e__/outage' && req.method === 'POST') {
          outageEnabled = Boolean(bodyJson.enabled);
          res.end(JSON.stringify({ ok: true, outageEnabled }));
          return;
        }
        if (reqUrl === '/__e2e__/force500' && req.method === 'POST') {
          force500Enabled = Boolean(bodyJson.enabled);
          res.end(JSON.stringify({ ok: true, force500Enabled }));
          return;
        }
        if (reqUrl === '/__e2e__/terminal-status' && req.method === 'POST') {
          const targetId = String(bodyJson.terminalId || terminalId);
          const nextStatus = bodyJson.status === 'revoked' ? 'revoked' : 'active';
          sqlite.prepare('UPDATE terminals SET status = ? WHERE id = ?').run(nextStatus, targetId);
          res.end(JSON.stringify({ ok: true, terminalId: targetId, status: nextStatus }));
          return;
        }
        if (reqUrl === '/__e2e__/seed' && req.method === 'GET') {
          res.end(
            JSON.stringify({
              orgId,
              restaurantId,
              branchId,
              terminalId,
              terminalToken,
              revokedTerminalId,
              revokedTerminalToken,
              ownerEmail,
              ownerPassword,
              ownerJwt,
            }),
          );
          return;
        }
        if (reqUrl === '/__e2e__/inspect' && req.method === 'GET') {
          const safeAll = (table: string) => {
            try {
              return sqlite.prepare(`SELECT * FROM ${table}`).all();
            } catch {
              return [];
            }
          };
          res.end(
            JSON.stringify({
              syncedOrders: safeAll('synced_orders'),
              syncEvents: safeAll('sync_events'),
              syncedClosures: safeAll('synced_cash_closures'),
              customerPayments: safeAll('customer_payments'),
              masterProducts: safeAll('master_products'),
              qrOrders: safeAll('qr_orders'),
            }),
          );
          return;
        }
      }

      if (outageEnabled) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Simulated cloud outage' }));
        return;
      }
      if (force500Enabled && !reqUrl.includes('/api/health')) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Simulated cloud 500 error' }));
        return;
      }

      const origin = `http://${req.headers.host || '127.0.0.1'}`;
      const fullUrl = new URL(reqUrl, origin).toString();

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else if (typeof v === 'string') {
          headers.set(k, v);
        }
      }

      const method = (req.method || 'GET').toUpperCase();
      const requestInit: RequestInit = {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : rawBody,
      };
      const webReq = new Request(fullUrl, requestInit);
      const ctx: any = {
        waitUntil: (promise: Promise<unknown>) => {
          promise.catch(() => {});
        },
        passThroughOnException: () => {},
      };

      const webRes = await worker.fetch(webReq, env, ctx);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const resBuf = Buffer.from(await webRes.arrayBuffer());
      res.end(resBuf);
    } catch (err: any) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err?.message || 'Harness internal error' }));
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(options.port ?? 0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const url = `http://127.0.0.1:${port}`;

  return {
    url,
    port,
    sqlite,
    env,
    orgId,
    restaurantId,
    branchId,
    terminalId,
    terminalToken,
    revokedTerminalId,
    revokedTerminalToken,
    ownerEmail,
    ownerPassword,
    ownerJwt,
    setOutage: (enabled: boolean) => {
      outageEnabled = enabled;
    },
    setForce500: (enabled: boolean) => {
      force500Enabled = enabled;
    },
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      sqlite.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

if (require.main === module) {
  const port = process.env.CLOUD_E2E_PORT ? Number(process.env.CLOUD_E2E_PORT) : 8787;
  startCloudApiHarness({ port })
    .then(async (handle) => {
      const health = await fetch(`${handle.url}/api/health`);
      console.log(`CLOUD_E2E_READY url=${handle.url} health=${health.status}`);
      if (process.env.CLOUD_E2E_ONCE === '1') {
        await handle.close();
        process.exit(0);
      }
      process.on('SIGINT', async () => {
        await handle.close();
        process.exit(0);
      });
      process.on('SIGTERM', async () => {
        await handle.close();
        process.exit(0);
      });
    })
    .catch((err) => {
      console.error('CLOUD_E2E_FAILED', err);
      process.exit(1);
    });
}

