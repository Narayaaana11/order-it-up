#!/usr/bin/env node
/**
 * Static parity check between the maintained React/Capacitor Android client
 * (`desktop-ui/src` + `order-it-up-react-apk`) and the Cloud Worker (`apps/cloud-api`).
 *
 * Every `/api/...` path used by the mobile/tablet web bundle must be either:
 *  - supported by a Cloud route prefix,
 *  - an explicit mobile compatibility adapter,
 *  - intentionally local/LAN-only, or
 *  - blocked on a partner integration.
 *
 * New client endpoints that fit none of these fail this check, so a screen
 * cannot silently start calling a route that only exists on the desktop LAN API.
 */

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const sourceDirs = [
  path.join(root, 'desktop-ui', 'src'),
  path.join(root, 'order-it-up-react-apk', 'config'),
  path.join(root, 'order-it-up-react-apk', 'scripts'),
];

function collectSourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx|js|jsx|cjs|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const sourceFiles = sourceDirs.flatMap(collectSourceFiles);
if (sourceFiles.length === 0) {
  console.error('No React/Capacitor Android source files found in desktop-ui/src or order-it-up-react-apk.');
  process.exit(1);
}

const endpoints = [];
const callRegex = /['"`](\/api\/[^'"`\s]+)['"`]/g;

for (const file of sourceFiles) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(callRegex)) {
    let raw = (match[1] ?? '').trim();
    raw = raw.split('?')[0].replace(/\$\{[^}]+\}/g, ':id');
    raw = raw.replace(/\/+$/, '');
    if (raw.length > '/api/'.length) {
      endpoints.push(raw);
    }
  }
}

const unique = [...new Set(endpoints)].sort();

// Cloud route prefixes present in apps/cloud-api/src (index + route modules).
const SUPPORTED = [
  '/api/health',
  '/api/ready',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/refresh',
  '/api/auth/setup',
  '/api/branches',
  '/api/restaurants',
  '/api/memberships',
  '/api/orders',
  '/api/tables',
  '/api/kitchen/tickets',
  '/api/customers',
  '/api/customers-search',
  '/api/crm/lookup',
  '/api/held-orders',
  '/api/cash-closures',
  '/api/payments',
  '/api/products',
  '/api/categories',
  '/api/menu-csv',
  '/api/staff',
  '/api/expenses',
  '/api/vendors',
  '/api/reservations',
  '/api/inventory',
  '/api/delivery',
  '/api/shifts',
  '/api/reports',
  '/api/accountant',
  '/api/analytics',
  '/api/catalog',
  '/api/cloud',
  '/api/addon-groups',
  '/api/ai',
  '/api/audit-log',
  '/api/audit-logs',
  '/api/realtime/events',
  '/api/transfers',
  '/api/pairing',
  '/api/pos',
  '/api/qr',
  '/api/subscription',
  '/api/pilot',
  '/api/platform-admin',
];

// Endpoints intentionally not served by Cloud, with the reason shown to users.
const LOCAL_ONLY = {
  '/api/ai/insights': 'Desktop/local AI assistant; Cloud has no model service.',
  '/api/ai/copilot': 'Desktop/local AI assistant; Cloud has no model service.',
  '/api/whatsapp/status': 'WhatsApp integration is configured on the local restaurant server.',
  '/api/whatsapp/send': 'WhatsApp messaging is executed on the local restaurant server.',
  '/api/server-app/info': 'LAN server discovery/info is desktop-only.',
  '/api/kds': 'Legacy LAN KDS endpoint; Cloud uses /api/kitchen/tickets.',
  '/api/auth/pin-login': 'LAN desktop PIN login; Cloud uses email/password /api/auth/login.',
  '/api/auth/quick-login': 'LAN desktop quick-switch login; Cloud uses /api/auth/login.',
  '/api/auth/quick-users': 'LAN desktop quick-user list; Cloud uses /api/auth/login.',
  '/api/auth/recover-password': 'Local desktop password recovery; Cloud uses setup/reset links.',
  '/api/bills/generate': 'Local desktop bill generator; Cloud generates bills inline on order creation.',
  '/api/cash-drawer/current': 'Local desktop cash drawer; Cloud uses /api/cash-closures.',
  '/api/cash-drawer/movement': 'Local desktop cash drawer movement; Cloud uses /api/cash-closures.',
  '/api/cash-drawer/open': 'Local desktop cash drawer; Cloud uses /api/cash-closures.',
  '/api/cash-drawer/close': 'Local desktop cash drawer; Cloud uses /api/cash-closures.',
  '/api/support/tickets': 'Local desktop support diagnostics; Cloud uses platform-admin inbox.',
};

const PARTNER_GATED = {
  '/api/aggregators/orders': 'Swiggy/Zomato ingestion requires partner certification and live credentials.',
  '/api/online-orders': 'Swiggy/Zomato ingestion requires partner certification and live credentials.',
};

function matchesPrefix(endpoint, prefix) {
  return endpoint === prefix || endpoint.startsWith(`${prefix}/`);
}

const rows = unique.map((endpoint) => {
  const supported = SUPPORTED.find((prefix) => matchesPrefix(endpoint, prefix));
  if (supported) return { endpoint, status: 'cloud', detail: supported };
  const local = Object.keys(LOCAL_ONLY).find((prefix) => matchesPrefix(endpoint, prefix));
  if (local) return { endpoint, status: 'local-only', detail: LOCAL_ONLY[local] };
  const partner = Object.keys(PARTNER_GATED).find((prefix) => matchesPrefix(endpoint, prefix));
  if (partner) return { endpoint, status: 'partner-gated', detail: PARTNER_GATED[partner] };
  return { endpoint, status: 'UNCLASSIFIED', detail: 'No Cloud route or explicit classification.' };
});

const width = Math.max(...rows.map((row) => row.endpoint.length));
for (const row of rows) {
  console.log(`${row.endpoint.padEnd(width)}  ${row.status.padEnd(13)}  ${row.detail}`);
}

const unclassified = rows.filter((row) => row.status === 'UNCLASSIFIED');
console.log(`\n${rows.length} mobile endpoints checked: ${rows.filter((row) => row.status === 'cloud').length} Cloud, ${rows.filter((row) => row.status === 'local-only').length} local-only, ${rows.filter((row) => row.status === 'partner-gated').length} partner-gated.`);

if (unclassified.length > 0) {
  console.error(`\nUnclassified mobile endpoints:\n- ${unclassified.map((row) => row.endpoint).join('\n- ')}`);
  console.error('Add a Cloud route, a mobile-compat adapter, or an explicit reason in scripts/check-mobile-cloud-parity.cjs and docs/MOBILE_CLOUD_SURFACE_MATRIX.md.');
  process.exitCode = 1;
}
