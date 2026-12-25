#!/usr/bin/env node
/**
 * End-to-End Environment & Endpoint Audit (Development & Production).
 * Never prints secret values — only key presence, URLs, and HTTP status codes.
 */

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const map = new Map();
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    map.set(key, val);
  }
  return map;
}

function assertValidUrl(val, allowedProtocols = ['http:', 'https:', 'ws:', 'wss:']) {
  try {
    const u = new URL(val);
    return allowedProtocols.includes(u.protocol);
  } catch {
    return false;
  }
}

async function probe(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(options.timeoutMs || 10_000),
  });
  const text = await res.text().catch(() => '');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON response (e.g. HTML)
  }
  return { status: res.status, ok: res.ok, headers: res.headers, text, json };
}

async function startLocalCloudHarness() {
  const child = spawn(
    'node',
    ['tests/run-electron-node-test.cjs', 'tests/helpers/cloud-api-e2e-harness.ts'],
    { cwd: root, env: { ...process.env, CLOUD_E2E_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const url = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`Cloud harness timeout:\n${buf}`)), 30_000);
    const onData = (chunk) => {
      buf += chunk.toString('utf8');
      const m = /CLOUD_E2E_READY\s+url=(http:\/\/[^\s]+)/.exec(buf);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Cloud harness exited ${code}:\n${buf}`));
    });
  });

  return {
    url,
    close: () => {
      if (!child.killed) child.kill('SIGTERM');
    },
  };
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function startLocalPosServer() {
  const mainPort = await findFreePort();
  const kdsPort = await findFreePort();
  const serverAppPort = await findFreePort();
  const baseUrl = `http://127.0.0.1:${mainPort}`;
  const kdsUrl = `http://127.0.0.1:${kdsPort}`;
  const serverAppUrl = `http://127.0.0.1:${serverAppPort}`;

  const child = spawn(
    'node',
    ['tests/run-electron-node-test.cjs', 'tests/e2e-server.cjs'],
    {
      cwd: root,
      env: {
        ...process.env,
        E2E_TASK_LOCAL_PORTS: '1',
        E2E_BASE_URL: baseUrl,
        E2E_KDS_BASE_URL: kdsUrl,
        E2E_SERVER_APP_BASE_URL: serverAppUrl,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  const deadline = Date.now() + 45_000;
  let lastErr = '';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local POS server exited early with code ${child.exitCode}`);
    }
    try {
      const r = await fetch(`${serverAppUrl}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) {
        return {
          baseUrl,
          kdsUrl,
          serverAppUrl,
          close: () => {
            if (!child.killed) child.kill('SIGTERM');
          },
        };
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for local POS server: ${lastErr}`);
}

async function main() {
  const results = [];
  let failures = 0;

  function record(category, name, ok, detail = '') {
    results.push({ category, name, ok, detail });
    const icon = ok ? 'PASS' : 'FAIL';
    console.log(`[${icon}] [${category}] ${name}${detail ? ` — ${detail}` : ''}`);
    if (!ok) failures++;
  }

  // ── 1. Environment Configuration Audit ─────────────────────────────────────
  const rootEnv = parseEnvFile(path.join(root, '.env'));
  const uiEnv = parseEnvFile(path.join(root, 'desktop-ui', '.env.local'));
  const apkEnv = parseEnvFile(path.join(root, 'order-it-up-react-apk', '.env.local'));
  const wranglerPath = path.join(root, 'apps', 'cloud-api', 'wrangler.toml');
  const wranglerRaw = fs.existsSync(wranglerPath) ? fs.readFileSync(wranglerPath, 'utf8') : '';

  record('ENV', '.env exists', Boolean(rootEnv));
  record('ENV', 'desktop-ui/.env.local exists', Boolean(uiEnv));
  record('ENV', 'order-it-up-react-apk/.env.local exists', Boolean(apkEnv));

  const requiredRootUrls = [
    'OIU_CLOUD_API_URL',
    'OIU_TERMINAL_CLOUD_API_URL',
    'NEXT_PUBLIC_OIU_CLOUD_API_URL',
    'NEXT_PUBLIC_OIU_WS_URL',
    'OIU_LANDING_URL',
    'OIU_APP_URL',
  ];
  for (const key of requiredRootUrls) {
    const val = rootEnv?.get(key) || '';
    record('ENV', `.env ${key}`, assertValidUrl(val), val || 'missing');
  }

  for (const key of ['NEXT_PUBLIC_OIU_CLOUD_API_URL', 'NEXT_PUBLIC_OIU_WS_URL', 'NEXT_PUBLIC_OIU_APP_URL']) {
    const val = uiEnv?.get(key) || '';
    record('ENV', `desktop-ui/.env.local ${key}`, assertValidUrl(val), val || 'missing');
  }

  for (const key of ['OIU_ANDROID_KEYSTORE_PATH', 'OIU_ANDROID_KEYSTORE_PASSWORD', 'OIU_ANDROID_KEY_ALIAS', 'OIU_ANDROID_KEY_PASSWORD']) {
    record('ENV', `android/.env.local ${key}`, Boolean(apkEnv?.get(key)), apkEnv?.get(key) ? '<SET>' : 'missing');
  }

  record('ENV', 'wrangler.toml production D1 & KV', wranglerRaw.includes('orderitup-d1-prod') && wranglerRaw.includes('EDGE_KV'));
  record('ENV', 'wrangler.toml staging D1 & KV', wranglerRaw.includes('orderitup-d1-staging') && wranglerRaw.includes('[env.staging]'));

  // ── 1b. Cloudflare Worker & Pages Env Parity Audit ─────────────────────────
  const requiredWranglerVars = [
    'ENVIRONMENT',
    'ALLOW_SELF_SERVICE_REGISTRATION',
    'REQUIRE_PROVIDER_VERIFIED_NONCASH',
    'FRONTEND_ORIGIN',
    'ARCHIVE_S3_BUCKET',
    'ARCHIVE_S3_REGION',
  ];
  for (const key of requiredWranglerVars) {
    const hasVar = new RegExp(`^\\s*${key}\\s*=`, 'm').test(wranglerRaw);
    record('CLOUDFLARE', `wrangler.toml [vars] ${key}`, hasVar);
  }
  record('CLOUDFLARE', 'wrangler.toml binding REALTIME_HUB (Durable Object)', wranglerRaw.includes('REALTIME_HUB'));

  const deployPagesPath = path.join(root, '.github', 'workflows', 'deploy-pages.yml');
  const deployPagesRaw = fs.existsSync(deployPagesPath) ? fs.readFileSync(deployPagesPath, 'utf8') : '';
  const pagesVars = [
    'NEXT_PUBLIC_OIU_LANDING_URL',
    'NEXT_PUBLIC_OIU_SITE_URL',
    'NEXT_PUBLIC_OIU_APP_URL',
    'NEXT_PUBLIC_OIU_CLOUD_PORTAL_URL',
    'NEXT_PUBLIC_OIU_REDIRECT_URL',
    'NEXT_PUBLIC_OIU_PILOT_ACCESS_URL',
    'NEXT_PUBLIC_OIU_CLOUD_API_URL',
    'NEXT_PUBLIC_OIU_WS_URL',
  ];
  for (const key of pagesVars) {
    record('CLOUDFLARE', `deploy-pages.yml ${key}`, deployPagesRaw.includes(key));
  }

  // ── 2. Development Endpoints (Local Cloud API + Local Desktop POS/KDS/Server) ─
  let cloudHarness = null;
  let localPos = null;
  try {
    cloudHarness = await startLocalCloudHarness();
    const seedRes = await probe(`${cloudHarness.url}/__e2e__/seed`);
    const seed = seedRes.json;

    const devCloudChecks = [
      ['GET /api/health', `${cloudHarness.url}/api/health`, {}],
      ['GET /ready', `${cloudHarness.url}/ready`, {}],
      ['GET /api/subscription/plans', `${cloudHarness.url}/api/subscription/plans`, { headers: { Authorization: `Bearer ${seed.ownerJwt}` } }],
      ['GET /api/pos/bootstrap', `${cloudHarness.url}/api/pos/bootstrap`, { headers: { Authorization: `Bearer ${seed.ownerJwt}` } }],
      ['GET /api/catalog/master', `${cloudHarness.url}/api/catalog/master`, { headers: { Authorization: `Bearer ${seed.ownerJwt}` } }],
      ['GET /api/orders', `${cloudHarness.url}/api/orders`, { headers: { Authorization: `Bearer ${seed.ownerJwt}` } }],
    ];

    for (const [label, target, opts] of devCloudChecks) {
      const r = await probe(target, opts);
      record('DEV-CLOUD', label, r.ok, `HTTP ${r.status}`);
    }

    const loginRes = await probe(`${cloudHarness.url}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: seed.ownerEmail, password: seed.ownerPassword }),
    });
    record('DEV-CLOUD', 'POST /api/auth/login', loginRes.ok && Boolean(loginRes.json?.token), `HTTP ${loginRes.status}`);

    const syncRes = await probe(`${cloudHarness.url}/api/pos/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${seed.terminalToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ terminal_id: seed.terminalId, events: [] }),
    });
    record('DEV-CLOUD', 'POST /api/pos/events (terminal auth)', syncRes.ok, `HTTP ${syncRes.status}`);

    localPos = await startLocalPosServer();
    const posHealth = await probe(`${localPos.baseUrl}/api/health`);
    record('DEV-POS', 'GET :3001 /api/health', posHealth.ok, `HTTP ${posHealth.status}`);

    const kdsHealth = await probe(`${localPos.kdsUrl}/api/health`);
    record('DEV-POS', 'GET :3002 KDS /api/health', kdsHealth.ok, `HTTP ${kdsHealth.status}`);

    const srvHealth = await probe(`${localPos.serverAppUrl}/api/health`);
    record('DEV-POS', 'GET :3003 Server App /api/health', srvHealth.ok, `HTTP ${srvHealth.status}`);

    const posLogin = await probe(`${localPos.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@orderitup.local', password: process.env.E2E_PASSWORD || 'E2ePass123!' }),
    });
    const posToken = posLogin.json?.access_token || posLogin.json?.token || '';
    record('DEV-POS', 'POST /api/auth/login', posLogin.ok && Boolean(posToken), `HTTP ${posLogin.status}`);

    const posRoutes = [
      ['GET /api/categories', '/api/categories'],
      ['GET /api/products', '/api/products'],
      ['GET /api/orders', '/api/orders'],
      ['GET /api/tables', '/api/tables'],
      ['GET /api/settings', '/api/settings'],
      ['GET /api/reports/summary', '/api/reports/summary'],
      ['GET /api/system/sync-status', '/api/system/sync-status'],
      ['GET /api/system/sync-outbox', '/api/system/sync-outbox'],
    ];
    for (const [label, p] of posRoutes) {
      const r = await probe(`${localPos.baseUrl}${p}`, {
        headers: { Authorization: `Bearer ${posToken}` },
      });
      record('DEV-POS', label, r.ok, `HTTP ${r.status}`);
    }
  } finally {
    localPos?.close();
    cloudHarness?.close();
  }

  // ── 3. Production Endpoints (Non-Mutating Probes) ──────────────────────────
  const prodApi = (rootEnv?.get('OIU_CLOUD_API_URL') || 'https://orderitup-cloud-api.narayaaana11.workers.dev').replace(/\/+$/, '');
  const prodApp = (rootEnv?.get('OIU_APP_URL') || 'https://orderitup-app.pages.dev').replace(/\/+$/, '');
  const prodLanding = (rootEnv?.get('OIU_LANDING_URL') || 'https://orderitup.pages.dev').replace(/\/+$/, '');

  const prodChecks = [
    ['GET /api/health', `${prodApi}/api/health`, (r) => r.status === 200],
    ['GET /ready', `${prodApi}/ready`, (r) => r.status === 200 && r.json?.status === 'ready'],
    ['Auth guard GET /api/subscription/plans (401)', `${prodApi}/api/subscription/plans`, (r) => r.status === 401],
    ['CORS preflight (app.pages.dev)', `${prodApi}/api/health`, (r) => r.status >= 200 && r.status < 300 && Boolean(r.headers.get('access-control-allow-origin')), {
      method: 'OPTIONS',
      headers: { Origin: prodApp, 'Access-Control-Request-Method': 'GET' },
    }],
    ['Auth guard GET /api/orders (401)', `${prodApi}/api/orders`, (r) => r.status === 401],
    ['Auth guard POST /api/pos/events (401)', `${prodApi}/api/pos/events`, (r) => r.status === 401, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terminal_id: 'probe', events: [] }),
    }],
    ['Live Worker JWT_SECRET configured (POST /api/auth/login -> 401)', `${prodApi}/api/auth/login`, (r) => r.status === 401, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'probe-nonexistent@orderitup.test', password: 'InvalidProbePassword1!' }),
    }],
    ['Web App Pages 200', `${prodApp}/`, (r) => r.status === 200 && r.text.includes('<html')],
    ['Landing Pages 200', `${prodLanding}/`, (r) => r.status === 200 && r.text.includes('<html')],
  ];

  for (const [label, target, validator, opts] of prodChecks) {
    try {
      const r = await probe(target, opts || {});
      record('PROD', label, validator(r), `HTTP ${r.status}`);
    } catch (err) {
      record('PROD', label, false, err instanceof Error ? err.message : String(err));
    }
  }

  console.log(`\nSummary: ${results.length - failures}/${results.length} checks passed.`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
