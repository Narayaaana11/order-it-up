/**
 * Test suite for dev-only quick-users and quick-login endpoints.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const Module = require('module');
const originalLoad = Module._load;
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oiu-quick-login-'));
let mockIsPackaged = true;

Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') {
    return {
      app: {
        get isPackaged() {
          return mockIsPackaged;
        },
        getPath: () => testDir,
        getVersion: () => 'test',
      },
    };
  }
  return originalLoad.apply(this, arguments as any);
};

const bcrypt = require('bcryptjs');
const request = require('supertest');
const {
  initTestDb,
  createApp,
  assertEqual,
  assert,
  getResults,
  closeDatabase,
  now,
} = require('./helpers/test-setup');

const { authRoutes, isQuickLoginAllowed } = require('../main/routes/auth');

async function run() {
  console.log('Testing Quick Login endpoints...');
  console.log('='.repeat(60));

  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  const db = initTestDb();
  const timestamp = now();
  const pwHash = bcrypt.hashSync('Pass1234!', 10);

  db.prepare(`
    INSERT INTO branches (id, code, name, created_at, updated_at)
    VALUES ('br-1', 'BR1', 'Spice Garden Bistro', ?, ?)
  `).run(timestamp, timestamp);

  db.prepare(`
    INSERT INTO users (id, name, email, password, role, branch_id, is_active, created_at, updated_at)
    VALUES
      ('u-chef', 'Chef Vikram', 'chef@spice.in', ?, 'chef', 'br-1', 1, ?, ?),
      ('u-owner', 'Aarav Mehta', 'owner@spice.in', ?, 'owner', 'br-1', 1, ?, ?),
      ('u-inactive', 'Inactive User', 'inactive@spice.in', ?, 'cashier', 'br-1', 0, ?, ?)
  `).run(pwHash, timestamp, timestamp, pwHash, timestamp, timestamp, pwHash, timestamp, timestamp);

  const app = createApp({ '/api/auth': authRoutes });

  // 1. GET /api/auth/quick-users returns active users ordered by branch + role hierarchy, without secrets
  const listRes = await request(app).get('/api/auth/quick-users');
  assertEqual(listRes.status, 200, 'GET /api/auth/quick-users returns 200 in dev loopback');
  assertEqual(listRes.body.users.length, 2, 'Only active users are returned');
  assertEqual(listRes.body.users[0].id, 'u-owner', 'Owner is ordered before chef');
  assertEqual(listRes.body.users[0].branch_name, 'Spice Garden Bistro', 'Branch name is included');
  assert(!('password' in listRes.body.users[0]), 'Password hash is not exposed');
  assert(!('pin_hash' in listRes.body.users[0]), 'PIN hash is not exposed');

  // 2. POST /api/auth/quick-login issues JWT and tenant for active user
  const loginRes = await request(app)
    .post('/api/auth/quick-login')
    .send({ userId: 'u-chef' });
  assertEqual(loginRes.status, 200, 'POST /api/auth/quick-login succeeds for active user');
  assert(!!loginRes.body.access_token, 'Quick login returns access_token');
  assertEqual(loginRes.body.user.id, 'u-chef', 'Quick login returns matched user');
  assertEqual(loginRes.body.user.role, 'chef', 'Quick login returns user role');
  assert(Array.isArray(loginRes.body.tenants) && loginRes.body.tenants.length === 1, 'Quick login returns tenant');

  // 3. Inactive or unknown users are rejected
  const inactiveRes = await request(app)
    .post('/api/auth/quick-login')
    .send({ userId: 'u-inactive' });
  assertEqual(inactiveRes.status, 404, 'Inactive user is rejected with 404');

  const missingRes = await request(app)
    .post('/api/auth/quick-login')
    .send({});
  assertEqual(missingRes.status, 400, 'Missing userId returns 400');

  // 4. Gating rejects non-loopback and packaged production mode
  assertEqual(isQuickLoginAllowed({ ip: '127.0.0.1' } as any), true, 'Allows 127.0.0.1 in dev');
  assertEqual(isQuickLoginAllowed({ ip: '192.168.1.50' } as any), false, 'Rejects non-loopback IP');

  const prevNodeEnv2 = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  mockIsPackaged = true;
  const prodRes = await request(app).get('/api/auth/quick-users');
  assertEqual(prodRes.status, 403, 'Rejects quick-users in packaged production mode');
  process.env.NODE_ENV = prevNodeEnv ?? prevNodeEnv2;

  closeDatabase();
  fs.rmSync(testDir, { recursive: true, force: true });

  const { failed } = getResults();
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
