/**
 * Order It Up Cloud Edge Worker - Serverless Multi-Branch Backend (Cloudflare Workers + D1)
 */

import { Env, handleGeneratePairing, handleClaimPairing, handleDisconnectTerminal } from './routes/pairing';
import { handleRegisterPilotInvitation, handleRegisterTenant } from './routes/registration';
import { handleIngestSyncEvents } from './routes/sync';
import { handleAnalyticsOverview, handleInventoryValuation, handleMenuEngineering } from './routes/analytics';
import { handleDashboardReport } from './routes/dashboard-reports';
import { handleAccountantClosures, handleAccountantTaxSummary, handleTallyExport } from './routes/accountant';
import { handleGetMasterCatalog, handleSaveMasterProduct, handleGetBranchCatalog, handleSetBranchOverride } from './routes/catalog';
import { handleDeleteAddon, handleDeleteAddonGroup, handleListAddonGroups, handleSaveAddon, handleSaveAddonGroup } from './routes/addons';
import { handleListTransfers, handleCreateTransfer, handleUpdateTransferStatus } from './routes/transfers';
import {
  handleListRestaurants,
  handleCreateRestaurant,
  handleListBranches,
  handleCreateBranch,
  handleListMemberships,
  handleCreateOrUpdateMembership,
  handleRevokeMembership,
} from './routes/hierarchy';
import {
  handleListOrders,
  handleGetOrder,
  handleCreateOrder,
  handleAddOrderItems,
  handleUpdateOrderStatus,
  handleUpdateOrderPayment,
  handleGetOrderPayments,
  handleRecordCustomerPayment,
  handleRefundCustomerPayment,
  handleListTables,
  handleCreateTable,
  handleUpdateTableStatus,
  handleUpdateTable,
  handleSetTableActive,
  handleListKitchenTickets,
  handleUpdateKitchenTicketStatus,
} from './routes/operations';
import { getUserMemberships, isOrgOwnerOrAdmin, isOrgAccountant, isAuthorizedForBranch } from './rbac';
import { createJWT, verifyJWT, hashPassword, verifyPassword, hashString, isSecretValid } from './auth';
import { checkRateLimit, createRateLimitResponse, getClientIp, DEFAULT_RATE_LIMITS, getEffectiveLimit } from './rate-limit';
import { handlePlatformAdminRequest } from './routes/platform-admin';
import { handleCreatePilotRequest, purgeExpiredPilotRequests } from './routes/pilot-requests';
import { handleCreateSaasSubscriptionOrder, handleVerifySaasSubscriptionPayment, handleRazorpaySubscriptionWebhook } from './routes/subscription-payments';
import { resolveOrganizationAccess, requiredPlanFeature } from './subscriptions';
import { calculateFeatureQuote, isValidFeatureKey, normalizeEntitlements, type FeatureKey } from '../../../shared/feature-catalog';
import {
  handleCreatePublicQrOrder,
  handleGenerateTableQrCode,
  handleGetPublicQrMenu,
  handleGetPublicQrOrder,
} from './routes/public-qr';
import { handleQrPosDelivery } from './routes/qr-pos-delivery';
import { handleRestaurantOpsRequest } from './routes/restaurant-ops';
import { handleCatalogAdminRequest } from './routes/catalog-admin';
import { handleCustomersRequest } from './routes/customers';
import { handleStaffRequest } from './routes/staff';
import { handleMenuCsvRequest } from './routes/menu-csv';
import { handleMobileCompatRequest, handleRefreshSession } from './routes/mobile-compat';
import { handleGuestPaymentsRequest, handleGuestPaymentWebhook } from './routes/guest-payments';
import { handleListInvoices, handleGetInvoice } from './routes/invoices';
import { handleStorageRequest } from './routes/storage';
import { handleArchiveRequest } from './routes/archive';
import { handlePosParityRequest, handleAggregatorWebhook } from './routes/pos-parity';
import { runScheduledTiering } from './services/archive-tiering';
import { RealtimeHub } from './durable-objects/realtime-hub';
import { seedDemoUsersAndWorkspace } from './demo-seed';
import { processDueBackgroundJobs } from './services/background-jobs';
import {
  AUTH_CACHE_TTL_SECONDS,
  BOOTSTRAP_CACHE_TTL_SECONDS,
  getCachedJson,
  orgAccessCacheKey,
  posBootstrapCacheKey,
  putCachedJson,
  SETTINGS_CACHE_TTL_SECONDS,
  settingsBundleCacheKey,
  userMembershipsCacheKey,
  withInFlightDedup,
} from './edge-cache';

export { RealtimeHub };

function corsHeaders(request?: Request, env?: Env): Record<string, string> {
  const requestOrigin = request?.headers.get('Origin');
  const allowedOrigins = (env?.FRONTEND_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const restrictedEnvironment = env?.ENVIRONMENT === 'production' || env?.ENVIRONMENT === 'staging';

  // Keep the CORS policy explicit. Reflect only requested header names that are
  // part of this API's allowlist, so browsers can use the same policy across
  // Worker deployments without ever allowing arbitrary client-supplied headers.
  const allowedRequestHeaders = new Set([
    'content-type',
    'authorization',
    'x-requested-with',
    'idempotency-key',
    'x-razorpay-signature',
    'x-razorpay-event-id',
    'x-org-id',
    'x-webhook-secret',
    'x-api-key',
  ]);
  const requestedHeaders = (request?.headers.get('Access-Control-Request-Headers') || '')
    .split(',')
    .map((header) => header.trim().toLowerCase())
    .filter((header) => header && allowedRequestHeaders.has(header));
  const headerNames: Record<string, string> = {
    'content-type': 'Content-Type',
    authorization: 'Authorization',
    'x-requested-with': 'X-Requested-With',
    'idempotency-key': 'Idempotency-Key',
    'x-razorpay-signature': 'X-Razorpay-Signature',
    'x-razorpay-event-id': 'X-Razorpay-Event-Id',
    'x-org-id': 'X-Org-Id',
    'x-webhook-secret': 'X-Webhook-Secret',
    'x-api-key': 'X-Api-Key',
  };
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': requestedHeaders.length
      ? [...new Set(requestedHeaders)].map((header) => headerNames[header]).join(', ')
      : 'Content-Type, Authorization, X-Requested-With, Idempotency-Key, X-Razorpay-Signature, X-Razorpay-Event-Id, X-Org-Id, X-Webhook-Secret, X-Api-Key',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin, Access-Control-Request-Headers',
  };

  if (restrictedEnvironment) {
    // Production and staging require an explicit exact-origin allowlist.
    // Wildcard entries are deliberately not accepted in restricted environments.
    if (requestOrigin && allowedOrigins.includes(requestOrigin) && !allowedOrigins.includes('*')) {
      headers['Access-Control-Allow-Origin'] = requestOrigin;
    }
  } else if (allowedOrigins.length === 0 || allowedOrigins.includes('*')) {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
    headers['Access-Control-Allow-Origin'] = requestOrigin;
  }

  return headers;
}

const REQUIRED_READINESS_TABLES = [
  'organizations', 'branches', 'cloud_users', 'terminals', 'pairing_tokens', 'master_categories',
  'master_products', 'branch_product_overrides', 'synced_orders', 'synced_order_items',
  'synced_cash_closures', 'inventory_transfers', 'rate_limits', 'sync_events', 'restaurants',
  'memberships', 'dining_tables', 'kitchen_tickets', 'customer_payments', 'saas_plans',
  'organization_subscriptions', 'subscription_events', 'platform_admin_audit_log',
  'cloud_token_revocations', 'qr_table_tokens', 'qr_order_tracking_tokens', 'master_addon_groups',
  'master_addons', 'master_product_addon_groups', 'qr_order_idempotency', 'pilot_access_requests',
  'saas_subscription_payment_orders', 'saas_payment_webhook_events', 'qr_order_pos_deliveries',
  'pilot_access_invitations', 'restaurant_vendors', 'expense_categories', 'expenses',
  'reservations', 'ingredients', 'inventory_transactions', 'recipes', 'delivery_jobs',
  'customers', 'held_orders', 'payment_intents', 'payment_webhook_events',
  'purchase_orders', 'purchase_order_items', 'stock_counts', 'stock_count_items',
  'subscription_invoices', 'invoice_sequence', 'background_jobs', 'order_idempotency',
] as const;

function hasRequiredAuthenticationConfiguration(env: Env): boolean {
  const adminEmail = typeof env.PLATFORM_ADMIN_EMAIL === 'string' ? env.PLATFORM_ADMIN_EMAIL.trim() : '';
  const adminPasswordHash = typeof env.PLATFORM_ADMIN_PASSWORD_HASH === 'string' ? env.PLATFORM_ADMIN_PASSWORD_HASH.trim() : '';
  return isSecretValid(env.JWT_SECRET) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) &&
    /^scrypt\$N=\d+,r=\d+,p=\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/i.test(adminPasswordHash) &&
    isSecretValid(env.PLATFORM_ADMIN_JWT_SECRET) &&
    env.PLATFORM_ADMIN_JWT_SECRET !== env.JWT_SECRET;
}

async function handleReadiness(env: Env): Promise<Response> {
  if (!hasRequiredAuthenticationConfiguration(env)) {
    return Response.json({
      service: 'orderitup-cloud-api', status: 'not_ready', code: 'SERVICE_CONFIGURATION_INCOMPLETE',
    }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const placeholders = REQUIRED_READINESS_TABLES.map(() => '?').join(', ');
    const tables = await env.DB.prepare(`
      SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})
    `).bind(...REQUIRED_READINESS_TABLES).all<{ name: string }>();
    const present = new Set((tables.results || []).map((row) => row.name));
    if (REQUIRED_READINESS_TABLES.some((name) => !present.has(name))) {
      return Response.json({
        service: 'orderitup-cloud-api', status: 'not_ready', code: 'DATABASE_SCHEMA_INCOMPLETE',
      }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    await env.DB.prepare('SELECT account_status FROM organizations LIMIT 0').all();
    await env.DB.prepare('SELECT product_sku FROM synced_order_items LIMIT 0').all();
    await env.DB.prepare('SELECT completed_at FROM synced_orders LIMIT 0').all();
    return Response.json({ service: 'orderitup-cloud-api', status: 'ready' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const errorText = String((error as Error)?.message || error);
    const schemaIssue = /no such (table|column)|schema/i.test(errorText);
    return Response.json({
      service: 'orderitup-cloud-api', status: 'not_ready',
      code: schemaIssue ? 'DATABASE_SCHEMA_INCOMPLETE' : 'DATABASE_UNAVAILABLE',
    }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const startMs = Date.now();
    const requestId = request.headers.get('X-Request-Id') || crypto.randomUUID();
    const url = new URL(request.url);
    const method = request.method;

    // Handle CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(request, env) });
    }

    try {
      const response = await routeRequest(request, env, url, method, ctx);
      if (response.status === 101) {
        return response;
      }
      const durationMs = Date.now() - startMs;
      // Attach CORS & observability headers
      const headers = new Headers(response.headers);
      for (const [key, val] of Object.entries(corsHeaders(request, env))) {
        headers.set(key, val);
      }
      headers.set('X-Request-Id', requestId);
      headers.set('Server-Timing', `worker;dur=${durationMs}`);
      if (durationMs > 800) {
        console.log(JSON.stringify({
          level: 'warn',
          event: 'slow_request',
          requestId,
          method,
          path: url.pathname,
          status: response.status,
          durationMs,
        }));
      }
      if (url.pathname === '/api/pilot-requests' ||
        url.pathname.startsWith('/api/platform-admin/') ||
        url.pathname.startsWith('/api/auth/') ||
        url.pathname === '/api/pilot-invitations/redeem') {
        headers.set('Cache-Control', 'no-store');
      }
      if (url.pathname === '/api/webhooks/razorpay') headers.set('Cache-Control', 'no-store');
      if (url.pathname === '/api/webhooks/razorpay-payments') headers.set('Cache-Control', 'no-store');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (err: any) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'unhandled_worker_error',
        requestId,
        method,
        path: url.pathname,
        message: String(err?.message || err),
      }));
      return Response.json(
        { error: 'Internal Server Error', requestId },
        { status: 500, headers: { ...corsHeaders(request, env), 'X-Request-Id': requestId } }
      );
    }
  },
  scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext): void {
    const pingCron = async (suffix = '') => {
      const base = env.HEALTHCHECKS_CRON_URL?.trim().replace(/\/+$/, '');
      if (!base) return;
      await fetch(`${base}${suffix}`, { method: 'GET' }).catch(() => { });
    };
    context.waitUntil(
      Promise.all([
        purgeExpiredPilotRequests(env),
        runScheduledTiering(env),
        processDueBackgroundJobs(env, 25),
      ])
        .then(() => pingCron())
        .catch(async (error) => {
          console.error('[Cron] Scheduled retention/tiering job failed:', error);
          await pingCron('/fail');
          throw error;
        })
    );
  },
};

async function routeRequest(request: Request, env: Env, url: URL, method: string, ctx?: ExecutionContext): Promise<Response> {
  const rawPath = url.pathname;
  // Normalize path to always begin with /api/ for uniform routing
  const path = rawPath.startsWith('/api') ? rawPath : `/api${rawPath === '/' ? '' : rawPath}`;

  // 1. Health check
  if (rawPath === '/' || rawPath === '/health' || path === '/api/health') {
    return Response.json({
      service: 'orderitup-cloud-api',
      version: '1.0.0',
      status: 'operational',
      engine: 'Cloudflare Workers + D1',
      bindings: {
        d1: Boolean(env.DB),
        kv: Boolean(env.EDGE_KV),
        realtime: Boolean(env.REALTIME_HUB),
        r2: Boolean(env.MEDIA_BUCKET),
        archive_s3: Boolean(
          env.ARCHIVE_S3_BUCKET &&
          env.ARCHIVE_S3_REGION &&
          env.ARCHIVE_S3_ACCESS_KEY_ID &&
          env.ARCHIVE_S3_SECRET_ACCESS_KEY,
        ),
      },
    });
  }

  if ((rawPath === '/ready' || path === '/api/ready') && method === 'GET') {
    return handleReadiness(env);
  }

  // 1b. Setup status check (Cloud SaaS is always initialized; no desktop wizard needed)
  if (path === '/api/auth/setup/status' && method === 'GET') {
    return Response.json({
      needsSetup: false,
      masterPinAvailable: false,
      mode: 'cloud_saas',
      status: 'operational'
    });
  }

  if (path === '/api/pilot-requests' && method === 'POST') {
    return handleCreatePilotRequest(request, env);
  }

  if (path === '/api/pilot-invitations/redeem' && method === 'POST') {
    return handleRegisterPilotInvitation(request, env);
  }

  // Razorpay server-to-server delivery uses its own HMAC over the raw body.
  if (path === '/api/webhooks/razorpay' && method === 'POST') {
    return handleRazorpaySubscriptionWebhook(request, env);
  }

  // Guest bill payments are settled from the signed provider callback too.
  if (path === '/api/webhooks/razorpay-payments' && method === 'POST') {
    return handleGuestPaymentWebhook(request, env);
  }

  // 2. Auth: Login
  if (path === '/api/auth/login' && method === 'POST') {
    if (!isSecretValid(env.JWT_SECRET)) {
      return Response.json(
        { error: 'Server authentication service is misconfigured' },
        { status: 500 }
      );
    }

    // 2a. IP-based rate limiting (configurable via RATE_LIMIT_LOGIN_IP, default 30 attempts/min)
    const clientIp = getClientIp(request);
    const ipLimit = await checkRateLimit(env.DB, {
      keyPrefix: 'login_ip',
      identifier: clientIp,
      limit: getEffectiveLimit(env.RATE_LIMIT_LOGIN_IP, DEFAULT_RATE_LIMITS.LOGIN_IP.limit),
      windowSeconds: DEFAULT_RATE_LIMITS.LOGIN_IP.windowSeconds,
    });
    if (!ipLimit.allowed) {
      return createRateLimitResponse(ipLimit);
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'Invalid credentials' }, { status: 400 });
    }

    if (!body || typeof body !== 'object') {
      return Response.json({ error: 'Invalid credentials' }, { status: 400 });
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return Response.json({ error: 'Invalid credentials' }, { status: 400 });
    }

    // 2b. Account-based rate limiting (5 attempts per 5 minutes per normalized email)
    const accountLimit = await checkRateLimit(env.DB, {
      keyPrefix: 'login_account',
      identifier: email,
      limit: getEffectiveLimit(env.RATE_LIMIT_LOGIN_ACCOUNT, DEFAULT_RATE_LIMITS.LOGIN_ACCOUNT.limit),
      windowSeconds: DEFAULT_RATE_LIMITS.LOGIN_ACCOUNT.windowSeconds,
    });
    if (!accountLimit.allowed) {
      return createRateLimitResponse(accountLimit);
    }

    const user = await env.DB.prepare(`
      SELECT u.*, o.name as organization_name, o.currency, o.timezone,
             o.account_status, s.plan_code AS subscription_plan,
             s.status AS subscription_status, s.trial_ends_at, s.current_period_end
      FROM cloud_users u
      JOIN organizations o ON u.organization_id = o.id
      LEFT JOIN organization_subscriptions s ON s.organization_id = o.id
      WHERE u.email = ? AND u.status = 'active'
    `).bind(email).first<any>();

    // Fail closed on user not found, inactive, or null/empty password hash
    if (!user || !user.password_hash || typeof user.password_hash !== 'string' || user.password_hash.trim() === '') {
      // Run dummy verification with fixed parameters to mitigate timing-based account enumeration
      await verifyPassword(password, 'scrypt$N=16384,r=8,p=1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000');
      return Response.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const { valid, needsRehash } = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return Response.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // The platform operator can suspend an organization or subscription centrally.
    // Check this server-side after verifying the password to avoid leaking account state.
    if (user.account_status && user.account_status !== 'active') {
      return Response.json({ error: 'This organization is currently unavailable. Contact platform support.' }, { status: 403 });
    }
    if (['suspended', 'cancelled', 'expired'].includes(user.subscription_status)) {
      return Response.json({ error: 'This subscription is not active. Contact the organization owner or platform support.' }, { status: 402 });
    }

    // Rehash legacy hash (e.g. SHA-256) to modern scrypt on successful login
    if (needsRehash) {
      try {
        const modernHash = await hashPassword(password);
        await env.DB.prepare(`
          UPDATE cloud_users SET password_hash = ?, updated_at = ? WHERE id = ?
        `).bind(modernHash, new Date().toISOString(), user.id).run();
      } catch (err) {
        console.error('Failed to rehash legacy password:', err);
      }
    }

    // Update last_login_at and warm KV caches non-blockingly
    const nowIso = new Date().toISOString();
    const postLoginWork = Promise.all([
      env.DB.prepare('UPDATE cloud_users SET last_login_at = ? WHERE id = ?')
        .bind(nowIso, user.id).run().catch(() => { }),
      getUserMemberships(env.DB, user.organization_id, user.id)
        .then((m) => putCachedJson(env, userMembershipsCacheKey(user.organization_id, user.id), m, AUTH_CACHE_TTL_SECONDS))
        .catch(() => { }),
      resolveOrganizationAccess(env.DB, user.organization_id)
        .then((a) => putCachedJson(env, orgAccessCacheKey(user.organization_id), a, AUTH_CACHE_TTL_SECONDS))
        .catch(() => { }),
    ]);
    if (ctx?.waitUntil) {
      ctx.waitUntil(postLoginWork);
    } else {
      await postLoginWork;
    }

    // Generate JWT (28 days max expiration)
    const expiresIn = 28 * 86400;
    const exp = Math.floor(Date.now() / 1000) + expiresIn;
    const expiresAt = new Date(exp * 1000).toISOString();
    const token = await createJWT({
      sub: user.id,
      org: user.organization_id,
      email: user.email,
      role: user.role,
      branch: user.assigned_branch_id || null,
      exp
    }, env.JWT_SECRET);

    const tenantObj = {
      id: user.organization_id,
      name: user.organization_name,
      business_name: user.organization_name,
      slug: (user.organization_name || 'store').toLowerCase().replace(/\s+/g, '-'),
      database_name: 'cloud_d1',
      business_type: 'restaurant',
      country: user.country || 'IN',
      currency: user.currency || 'INR',
      timezone: user.timezone || 'Asia/Kolkata',
      plan: user.subscription_plan || 'saas_production',
      status: user.subscription_status || 'active',
      trial_expires_at: user.trial_ends_at || null,
      current_period_end: user.current_period_end || null,
      role: user.role,
    };

    return Response.json({
      token,
      access_token: token,
      expires_in: expiresIn,
      expires_at: expiresAt,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organization_id: user.organization_id,
        organization_name: user.organization_name,
        currency: user.currency,
        timezone: user.timezone,
        assigned_branch_id: user.assigned_branch_id || null
      },
      tenants: [tenantObj],
      tenant: tenantObj,
    });
  }

  // 2b. Auth: Self-Service Tenant Registration
  if ((path === '/api/auth/register' || path === '/api/auth/register-saas') && method === 'POST') {
    return handleRegisterTenant(request, env);
  }

  // 3. Demo / Initializer Setup Seed
  if (path === '/api/auth/setup-demo' && method === 'POST') {
    return handleSetupDemo(request, env);
  }

  // 4. POS Terminal Pairing (Claiming)
  if (path === '/api/pos/pair' && method === 'POST') {
    return handleClaimPairing(request, env);
  }
  if (path === '/api/pos/disconnect' && method === 'POST') {
    return handleDisconnectTerminal(request, env);
  }

  // 5. POS Ingest Events
  if (path === '/api/pos/events' && method === 'POST') {
    return handleIngestSyncEvents(request, env);
  }

  // Customer QR routes authenticate using per-table/order bearer capabilities,
  // not a Cloud Portal staff JWT. Table QR issuance remains staff-authenticated below.
  if (path === '/api/qr/menu' && method === 'GET') {
    return handleGetPublicQrMenu(env, request, url);
  }
  if (path === '/api/qr/order' && method === 'POST') {
    return handleCreatePublicQrOrder(env, request);
  }
  if (path.startsWith('/api/qr/order/') && method === 'GET') {
    const orderId = path.slice('/api/qr/order/'.length);
    if (!orderId || orderId.includes('/')) return Response.json({ error: 'Order not found' }, { status: 404 });
    return handleGetPublicQrOrder(env, request, orderId);
  }

  if ((path === '/api/aggregators/webhook' || /^\/api\/aggregators\/webhook\/[^/]+$/.test(path)) && method === 'POST') {
    return handleAggregatorWebhook(request, env, path);
  }

  // Terminal-authenticated Cloud QR inbox, isolated from Cloud Portal user JWTs.
  if (path === '/api/pos/qr-orders' || path === '/api/pos/catalog' || /^\/api\/pos\/qr-orders\/[^/]+\/ack$/.test(path)) {
    return handleQrPosDelivery(request, env, path);
  }

  // 5a. Isolated platform-level admin API; this auth namespace never falls through to restaurant JWT auth.
  if (path === '/api/platform-admin' || path.startsWith('/api/platform-admin/')) {
    return handlePlatformAdminRequest(request, env, path, method);
  }

  // Authenticated Portal Endpoints (Require Bearer JWT; WebSocket upgrades may pass ?token=)
  const authHeader = request.headers.get('Authorization') || '';
  const isRealtimeWsPath = path === '/api/realtime/ws' || path === '/api/ws/pos' || path === '/api/ws/kds' || rawPath === '/ws/pos' || rawPath === '/ws/kds';
  const isWsUpgrade = isRealtimeWsPath && request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim() || (isWsUpgrade ? (url.searchParams.get('token') || '').trim() : '');
  const claims = token && isSecretValid(env.JWT_SECRET) ? await verifyJWT(token, env.JWT_SECRET) : null;

  if (!claims) {
    return Response.json({ error: 'Unauthorized: valid cloud user token required' }, { status: 401 });
  }

  const tokenHash = await hashString(token);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const orgId = claims.org;
  const userId = claims.sub;

  const isAuthLifecyclePath =
    (path === '/api/auth/refresh' || path === '/api/auth/logout') && method === 'POST';

  const loadMembershipsCached = async () => {
    const key = userMembershipsCacheKey(orgId, userId);
    const cached = await getCachedJson<Awaited<ReturnType<typeof getUserMemberships>>>(env, key);
    if (cached) return cached;
    const fresh = await getUserMemberships(env.DB, orgId, userId);
    await putCachedJson(env, key, fresh, AUTH_CACHE_TTL_SECONDS);
    return fresh;
  };

  const loadOrgAccessCached = async () => {
    const key = orgAccessCacheKey(orgId);
    const cached = await getCachedJson<Awaited<ReturnType<typeof resolveOrganizationAccess>>>(env, key);
    if (cached) return cached;
    const fresh = await resolveOrganizationAccess(env.DB, orgId);
    await putCachedJson(env, key, fresh, AUTH_CACHE_TTL_SECONDS);
    return fresh;
  };

  const revokedQuery = env.DB.prepare(`
    SELECT 1 AS revoked FROM cloud_token_revocations
    WHERE token_hash = ? AND expires_at > ?
  `).bind(tokenHash, nowSeconds).first<any>();

  const [revokedToken, memberships, subscriptionAccess] = isAuthLifecyclePath
    ? [await revokedQuery, [], null]
    : await Promise.all([revokedQuery, loadMembershipsCached(), loadOrgAccessCached()]);

  if (revokedToken) {
    return Response.json({ error: 'Unauthorized: cloud user session has been revoked' }, { status: 401 });
  }

  // Mobile clients refresh a valid session without re-entering credentials.
  if (path === '/api/auth/refresh' && method === 'POST') {
    return handleRefreshSession(env, claims as any);
  }

  // Logout must remain available after membership or subscription revocation.
  // The verified bearer token itself is the session identifier.
  if (path === '/api/auth/logout' && method === 'POST') {
    await env.DB.prepare('DELETE FROM cloud_token_revocations WHERE expires_at <= ?')
      .bind(nowSeconds).run();
    await env.DB.prepare(`
      INSERT OR IGNORE INTO cloud_token_revocations (token_hash, expires_at, revoked_at)
      VALUES (?, ?, ?)
    `).bind(tokenHash, claims.exp, new Date().toISOString()).run();
    return Response.json({ success: true, message: 'Logged out successfully' });
  }

  // The D1 subscription row, not JWT role claims, is the source of plan access.
  // Auth session inspection and logout remain available so an expired owner can
  // see the reason and leave the session; ordinary operations are gated below.
  const resolvedAccess = subscriptionAccess!;
  const subscriptionManagementPath =
    path === '/api/auth/me' ||
    path === '/api/auth/logout' ||
    path === '/api/subscription' ||
    path === '/api/subscription/plans' ||
    path === '/api/subscription/create-order' ||
    path === '/api/subscription/verify-payment' ||
    path === '/api/subscription/request-addons' ||
    path === '/api/subscription/invoices' ||
    path.startsWith('/api/subscription/invoices/');
  if (!resolvedAccess.allowed && !subscriptionManagementPath) {
    const statusCode = resolvedAccess.organizationStatus !== 'active' ? 403 : 402;
    return Response.json({
      error: resolvedAccess.reason || 'Subscription access is unavailable.',
      code: statusCode === 402 ? 'SUBSCRIPTION_REQUIRED' : 'ORGANIZATION_UNAVAILABLE',
      subscription_status: resolvedAccess.subscriptionStatus,
      plan: resolvedAccess.planCode,
    }, { status: statusCode });
  }

  if (resolvedAccess.allowed) {
    const requiredFeature = requiredPlanFeature(path, method);
    if (requiredFeature && resolvedAccess.entitlements[requiredFeature] !== true) {
      return Response.json({
        error: 'This feature is not included in the current subscription plan.',
        code: 'PLAN_FEATURE_REQUIRED',
        feature: requiredFeature,
        plan: resolvedAccess.planCode,
      }, { status: 403 });
    }
  }

  if (memberships.length === 0) {
    return Response.json({ error: 'Forbidden: No active organization memberships' }, { status: 403 });
  }

  if (isRealtimeWsPath || path === '/api/realtime/events') {
    if (!env.REALTIME_HUB) {
      return Response.json({ error: 'Real-time Durable Object hub is not configured' }, { status: 503 });
    }
    const branchId = (url.searchParams.get('branch_id') || '').trim();
    if (!branchId) {
      return Response.json({ error: 'branch_id query parameter is required' }, { status: 400 });
    }
    const branch = await env.DB.prepare('SELECT id FROM branches WHERE id = ? AND organization_id = ?')
      .bind(branchId, orgId)
      .first<{ id: string }>();
    if (!branch || !(await isAuthorizedForBranch(env.DB, orgId, memberships, branchId)).authorized) {
      return Response.json({ error: 'Forbidden: branch access denied' }, { status: 403 });
    }
    const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName(`${orgId}:${branchId}`));
    if (path === '/api/realtime/events') {
      const since = url.searchParams.get('since') || '';
      const targetUrl = since ? `https://realtime-hub.internal/events?since=${encodeURIComponent(since)}` : 'https://realtime-hub.internal/events';
      return stub.fetch(targetUrl, { method: 'GET' });
    }
    return stub.fetch(request);
  }

  if (path === '/api/admin/backups' && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships)) {
      return Response.json({ error: 'Forbidden: owner or admin access required' }, { status: 403 });
    }
    if (!env.MEDIA_BUCKET) {
      return Response.json({
        ok: true,
        engine: 'd1-time-travel',
        r2Enabled: false,
        backups: [],
      });
    }
    const listing = await env.MEDIA_BUCKET.list({ prefix: `${orgId}/backups/`, limit: 50 });
    return Response.json({
      ok: true,
      engine: 'd1-time-travel+r2',
      r2Enabled: true,
      backups: listing.objects.map((obj) => ({
        key: obj.key,
        size: obj.size,
        uploaded: obj.uploaded.toISOString(),
      })),
    });
  }

  const storageResponse = await handleStorageRequest(request, env, path, method, orgId);
  if (storageResponse) return storageResponse;

  const archiveResponse = await handleArchiveRequest(request, env, path, method, orgId, memberships);
  if (archiveResponse) return archiveResponse;

  // Guest payment intents: provider-created, capture-verified, fail-closed.
  const guestPaymentsResponse = await handleGuestPaymentsRequest(request, env, path, method, claims, memberships);
  if (guestPaymentsResponse) return guestPaymentsResponse;

  // Mobile compatibility adapters (session refresh is handled above).
  const mobileCompatResponse = await handleMobileCompatRequest(request, env, path, method, claims, memberships);
  if (mobileCompatResponse) return mobileCompatResponse;

  // Organization customer registry used by the CRM screen and waiter seating.
  const customersResponse = await handleCustomersRequest(request, env, path, method, claims, memberships);
  if (customersResponse) return customersResponse;

  // Staff directory backed by cloud_users + memberships.
  const staffResponse = await handleStaffRequest(request, env, path, method, claims, memberships);
  if (staffResponse) return staffResponse;

  // Menu CSV templates, exports and imports for the product dashboard.
  const menuCsvResponse = await handleMenuCsvRequest(request, env, path, method, claims, memberships);
  if (menuCsvResponse) return menuCsvResponse;

  if (path === '/api/app/bootstrap' && method === 'GET') {
    const [businessRes, kdsEnabledRes, whatsappRes, themeRes, cloudAccRes, cloudRes] = await Promise.all([
      handlePosParityRequest(request, env, '/api/settings/business', 'GET', claims, memberships).catch(() => null),
      handlePosParityRequest(request, env, '/api/settings/kds_enabled', 'GET', claims, memberships).catch(() => null),
      handlePosParityRequest(request, env, '/api/whatsapp/status', 'GET', claims, memberships).catch(() => null),
      handlePosParityRequest(request, env, '/api/settings/theme_mode', 'GET', claims, memberships).catch(() => null),
      handlePosParityRequest(request, env, '/api/settings/cloud/account', 'GET', claims, memberships).catch(() => null),
      handlePosParityRequest(request, env, '/api/settings/cloud', 'GET', claims, memberships).catch(() => null),
    ]);
    const [business, kdsEnabled, whatsapp, themeMode, cloudAccount, cloud] = await Promise.all([
      businessRes ? businessRes.json().catch(() => ({})) : Promise.resolve({}),
      kdsEnabledRes ? kdsEnabledRes.json().catch(() => ({})) : Promise.resolve({}),
      whatsappRes ? whatsappRes.json().catch(() => ({})) : Promise.resolve({}),
      themeRes ? themeRes.json().catch(() => ({})) : Promise.resolve({}),
      cloudAccRes ? cloudAccRes.json().catch(() => ({})) : Promise.resolve({}),
      cloudRes ? cloudRes.json().catch(() => ({})) : Promise.resolve({}),
    ]);
    return Response.json({
      subscription: {
        plan: resolvedAccess.planCode,
        status: resolvedAccess.subscriptionStatus,
        entitlements: resolvedAccess.entitlements,
      },
      business,
      kds_enabled: (kdsEnabled as any)?.setting?.value !== 'false',
      whatsapp_enabled: Boolean((whatsapp as any)?.enabled),
      whatsapp_status: whatsapp,
      theme_mode: (themeMode as any)?.setting?.value || null,
      cloud_account: cloudAccount,
      cloud,
    });
  }

  if (path === '/api/settings/bundle' && method === 'GET') {
    const branchId = (url.searchParams.get('branch_id') || claims.branch || '').trim();
    const cacheKey = settingsBundleCacheKey(orgId, branchId);
    const cached = await getCachedJson<Record<string, unknown>>(env, cacheKey);
    if (cached) {
      return Response.json(cached, { headers: { 'X-Cache': 'HIT' } });
    }
    const bundle = await withInFlightDedup(cacheKey, async () => {
      const [
        businessRes, allSettingsRes, kdsRes, kdsEnabledRes, themeRes,
        loyaltyRes, discountRes, orderNumRes, googleDriveRes,
        printersRes, stationsRes, whatsappRes, cloudAccRes, cloudRes,
        categoriesRes, staffRes,
      ] = await Promise.all([
        handlePosParityRequest(request, env, '/api/settings/business', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/kds', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/kds_enabled', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/theme_mode', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/loyalty', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/discount', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/order-numbering', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/google-drive', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/printers', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/kitchen-stations', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/whatsapp/status', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/cloud/account', 'GET', claims, memberships).catch(() => null),
        handlePosParityRequest(request, env, '/api/settings/cloud', 'GET', claims, memberships).catch(() => null),
        handleCatalogAdminRequest(request, env, '/api/categories', 'GET', claims, memberships).catch(() => null),
        handleStaffRequest(request, env, '/api/staff', 'GET', claims, memberships).catch(() => null),
      ]);
      const [
        business, allSettings, kds, kdsEnabled, themeMode,
        loyalty, discount, orderNumbering, googleDrive,
        printers, stations, whatsapp, cloudAccount, cloud,
        categories, staff,
      ] = await Promise.all([
        businessRes ? businessRes.json().catch(() => ({})) : Promise.resolve({}),
        allSettingsRes ? allSettingsRes.json().catch(() => ({ settings: {} })) : Promise.resolve({ settings: {} }),
        kdsRes ? kdsRes.json().catch(() => ({})) : Promise.resolve({}),
        kdsEnabledRes ? kdsEnabledRes.json().catch(() => ({})) : Promise.resolve({}),
        themeRes ? themeRes.json().catch(() => ({})) : Promise.resolve({}),
        loyaltyRes ? loyaltyRes.json().catch(() => ({})) : Promise.resolve({}),
        discountRes ? discountRes.json().catch(() => ({})) : Promise.resolve({}),
        orderNumRes ? orderNumRes.json().catch(() => ({})) : Promise.resolve({}),
        googleDriveRes ? googleDriveRes.json().catch(() => ({})) : Promise.resolve({}),
        printersRes ? printersRes.json().catch(() => ({ printers: [] })) : Promise.resolve({ printers: [] }),
        stationsRes ? stationsRes.json().catch(() => ({ stations: [] })) : Promise.resolve({ stations: [] }),
        whatsappRes ? whatsappRes.json().catch(() => ({})) : Promise.resolve({}),
        cloudAccRes ? cloudAccRes.json().catch(() => ({})) : Promise.resolve({}),
        cloudRes ? cloudRes.json().catch(() => ({})) : Promise.resolve({}),
        categoriesRes ? categoriesRes.json().catch(() => ({ categories: [] })) : Promise.resolve({ categories: [] }),
        staffRes ? staffRes.json().catch(() => ({ staff: [] })) : Promise.resolve({ staff: [] }),
      ]);
      const payload = {
        business,
        settings: (allSettings as any)?.settings || {},
        kds,
        kds_enabled: (kdsEnabled as any)?.setting?.value !== 'false',
        theme_mode: (themeMode as any)?.setting?.value || 'system',
        loyalty,
        discount,
        order_numbering: orderNumbering,
        google_drive: googleDrive,
        printers: (printers as any)?.printers || [],
        kitchen_stations: (stations as any)?.stations || (stations as any)?.kitchenStations || [],
        whatsapp_status: whatsapp,
        cloud_account: cloudAccount,
        cloud,
        categories: (categories as any)?.categories || [],
        staff: (staff as any)?.staff || [],
      };
      await putCachedJson(env, cacheKey, payload, SETTINGS_CACHE_TTL_SECONDS);
      return payload;
    });
    return Response.json(bundle, { headers: { 'X-Cache': 'MISS' } });
  }

  if (path === '/api/pos/bootstrap' && method === 'GET') {
    const branchId = (url.searchParams.get('branch_id') || claims.branch || '').trim();
    const cacheKey = posBootstrapCacheKey(orgId, branchId);

    const loadStaticPosPart = async () => {
      const cached = await getCachedJson<Record<string, unknown>>(env, cacheKey);
      if (cached) return { data: cached, hit: true };
      const fresh = await withInFlightDedup(cacheKey, async () => {
        const [businessRes, settingsRes, categoriesRes, productsRes, taxRes, payRes] = await Promise.all([
          handlePosParityRequest(request, env, '/api/settings/business', 'GET', claims, memberships).catch(() => null),
          handlePosParityRequest(request, env, '/api/settings', 'GET', claims, memberships).catch(() => null),
          handleCatalogAdminRequest(request, env, '/api/categories', 'GET', claims, memberships).catch(() => null),
          handleCatalogAdminRequest(request, env, '/api/products', 'GET', claims, memberships).catch(() => null),
          handlePosParityRequest(request, env, '/api/tax-categories', 'GET', claims, memberships).catch(() => null),
          handlePosParityRequest(request, env, '/api/payment-methods', 'GET', claims, memberships).catch(() => null),
        ]);
        const [businessData, settingsData, categoriesData, productsData, taxData, payData] = await Promise.all([
          businessRes ? businessRes.json().catch(() => ({})) : Promise.resolve({}),
          settingsRes ? settingsRes.json().catch(() => ({ settings: {} })) : Promise.resolve({ settings: {} }),
          categoriesRes ? categoriesRes.json().catch(() => ({ categories: [] })) : Promise.resolve({ categories: [] }),
          productsRes ? productsRes.json().catch(() => ({ products: [] })) : Promise.resolve({ products: [] }),
          taxRes ? taxRes.json().catch(() => ({ taxCategories: [] })) : Promise.resolve({ taxCategories: [] }),
          payRes ? payRes.json().catch(() => ({ paymentMethods: [] })) : Promise.resolve({ paymentMethods: [] }),
        ]);
        const assembled = {
          version: Date.now(),
          business: businessData,
          settings: (settingsData as any)?.settings || {},
          categories: (categoriesData as any)?.categories || [],
          products: (productsData as any)?.products || [],
          taxCategories: (taxData as any)?.taxCategories || (taxData as any)?.categories || [],
          paymentMethods: (payData as any)?.paymentMethods || (payData as any)?.methods || [],
        };
        await putCachedJson(env, cacheKey, assembled, BOOTSTRAP_CACHE_TTL_SECONDS);
        return assembled;
      });
      return { data: fresh, hit: false };
    };

    const [staticPart, tablesRes] = await Promise.all([
      loadStaticPosPart(),
      handleListTables(request, env, claims, url, memberships).catch(() => null),
    ]);
    const tablesData = tablesRes && tablesRes.ok ? await tablesRes.json().catch(() => ({ tables: [] })) : { tables: [] };

    return Response.json(
      {
        ...staticPart.data,
        tables: (tablesData as any)?.tables || [],
      },
      { headers: { 'X-Cache': staticPart.hit ? 'HIT' : 'MISS' } },
    );
  }

  const posParityResponse = await handlePosParityRequest(request, env, path, method, claims, memberships);
  if (posParityResponse) return posParityResponse;

  // Desktop-compatible menu management (/products, /categories) backed by the
  // Cloud master catalog, so the web and tablet dashboards can edit the menu.
  const catalogAdminResponse = await handleCatalogAdminRequest(request, env, path, method, claims, memberships);
  if (catalogAdminResponse) return catalogAdminResponse;

  // Cloud restaurant operations suite (expenses, reservations, inventory,
  // shift closures, delivery dispatch). Branch authorization is enforced inside.
  const restaurantOpsResponse = await handleRestaurantOpsRequest(request, env, path, method, claims, memberships);
  if (restaurantOpsResponse) return restaurantOpsResponse;

  if (method === 'GET' && (path.startsWith('/reports/') || path.startsWith('/api/reports/'))) {
    return handleDashboardReport(request, env, orgId, memberships);
  }

  const qrCodeMatch = path.match(/^\/api\/qr\/tables\/([^/]+)\/code$/);
  if (qrCodeMatch && method === 'GET') {
    return handleGenerateTableQrCode(request, env, claims, decodeURIComponent(qrCodeMatch[1]));
  }

  // 5b. Auth: Current User & Session Validation (/api/auth/me)
  if (path === '/api/auth/me' && method === 'GET') {
    const user = await env.DB.prepare(`
      SELECT u.*, o.name as organization_name, o.currency, o.timezone, o.country,
             o.account_status, s.plan_code AS subscription_plan,
             s.status AS subscription_status, s.trial_ends_at, s.current_period_end
      FROM cloud_users u
      JOIN organizations o ON u.organization_id = o.id
      LEFT JOIN organization_subscriptions s ON s.organization_id = o.id
      WHERE u.id = ? AND u.status = 'active'
    `).bind(userId).first<any>();

    if (!user) {
      return Response.json({ error: 'User account not found' }, { status: 404 });
    }
    if (user.account_status && user.account_status !== 'active') {
      return Response.json({ error: 'This organization is currently unavailable. Contact platform support.' }, { status: 403 });
    }
    if (['suspended', 'cancelled', 'expired'].includes(user.subscription_status)) {
      return Response.json({ error: 'This subscription is not active. Contact the organization owner or platform support.' }, { status: 402 });
    }

    const tenantObj = {
      id: user.organization_id,
      name: user.organization_name,
      business_name: user.organization_name,
      slug: (user.organization_name || 'store').toLowerCase().replace(/\s+/g, '-'),
      database_name: 'cloud_d1',
      business_type: 'restaurant',
      country: user.country || 'IN',
      currency: user.currency || 'INR',
      timezone: user.timezone || 'Asia/Kolkata',
      plan: user.subscription_plan || 'saas_production',
      status: user.subscription_status || 'active',
      trial_expires_at: user.trial_ends_at || null,
      current_period_end: user.current_period_end || null,
      role: claims.role,
    };

    return Response.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: claims.role,
        organization_id: user.organization_id,
        organization_name: user.organization_name,
        currency: user.currency,
        timezone: user.timezone,
        assigned_branch_id: claims.branch || user.assigned_branch_id || null,
      },
      tenants: [tenantObj],
      tenant: tenantObj,
    });
  }

  // 5c. SaaS subscription status and catalogue (available even when a plan has expired).
  if (path === '/api/subscription' && method === 'GET') {
    const subscription = await env.DB.prepare(`
      SELECT s.id, s.plan_code, s.status, s.billing_cycle, s.currency, s.amount_minor,
             s.trial_ends_at, s.current_period_start, s.current_period_end,
             s.grace_period_end, s.cancel_at_period_end,
             s.entitlements_override_json, s.quote_notes,
             p.name AS plan_name, p.entitlements_json
      FROM organization_subscriptions s
      LEFT JOIN saas_plans p ON p.code = s.plan_code
      WHERE s.organization_id = ?
    `).bind(orgId).first<any>();

    if (!subscription) {
      return Response.json({
        subscription: {
          plan: 'legacy',
          status: 'active',
          current_period_end: null,
          entitlements: subscriptionAccess?.entitlements ?? {},
          legacy_access: true,
        },
        access: subscriptionAccess,
      });
    }

    return Response.json({
      subscription: {
        plan: subscription.plan_code,
        plan_name: subscription.entitlements_override_json ? 'Custom Feature Bundle' : subscription.plan_name,
        status: subscription.status,
        billing_cycle: subscription.billing_cycle,
        currency: subscription.currency,
        amount_minor: Number(subscription.amount_minor || 0),
        trial_ends_at: subscription.trial_ends_at,
        current_period_start: subscription.current_period_start,
        current_period_end: subscription.current_period_end,
        grace_period_end: subscription.grace_period_end,
        cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
        is_custom_bundle: Boolean(subscription.entitlements_override_json),
        quote_notes: subscription.quote_notes || null,
        entitlements: subscriptionAccess?.entitlements ?? {},
      },
      access: subscriptionAccess,
    });
  }
  if (path === '/api/subscription/plans' && method === 'GET') {
    const plans = await env.DB.prepare(`
      SELECT code, name, currency, monthly_price_minor, yearly_price_minor, entitlements_json
      FROM saas_plans WHERE is_active = 1 ORDER BY sort_order, code
    `).all<any>();
    return Response.json({ plans: plans.results || [] });
  }
  if (path === '/api/subscription/create-order' && method === 'POST') {
    return handleCreateSaasSubscriptionOrder(request, env, orgId, memberships);
  }
  if (path === '/api/subscription/verify-payment' && method === 'POST') {
    return handleVerifySaasSubscriptionPayment(request, env, orgId, memberships);
  }
  if (path === '/api/subscription/request-addons' && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships, orgId)) {
      return Response.json({ error: 'Only organization owners or managers can request add-ons.' }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as {
      billingCycle?: string;
      requestedFeatures?: unknown[];
      extraTerminals?: number;
      notes?: string;
    };
    const billingCycle: 'monthly' | 'yearly' = body.billingCycle === 'yearly' ? 'yearly' : 'monthly';
    const requestedFeatures: FeatureKey[] = Array.isArray(body.requestedFeatures)
      ? Array.from(new Set(body.requestedFeatures.filter(isValidFeatureKey)))
      : [];
    const extraTerminals = Math.max(0, Math.min(100, Math.floor(Number(body.extraTerminals) || 0)));

    const currentSub = await env.DB.prepare(
      'SELECT id, plan_code FROM organization_subscriptions WHERE organization_id = ?'
    ).bind(orgId).first<{ id: string; plan_code: string }>();

    const planFallback = currentSub?.plan_code === 'enterprise' || currentSub?.plan_code === 'pro' || currentSub?.plan_code === 'starter'
      ? currentSub.plan_code
      : 'starter';
    const merged = normalizeEntitlements(subscriptionAccess?.entitlements ?? {}, planFallback);
    for (const key of requestedFeatures) {
      merged[key] = true;
    }
    if (extraTerminals > 0) {
      merged.maxTerminals = Math.max(merged.maxTerminals, 1 + extraTerminals);
      if (merged.maxTerminals >= 2) merged.multiTerminal = true;
    }

    const quote = calculateFeatureQuote({ entitlements: merged, billingCycle });
    const requestId = `req-addons-${crypto.randomUUID()}`;
    const ts = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO subscription_events (id, organization_id, subscription_id, event_type, source, external_event_id, event_json, created_at)
      VALUES (?, ?, ?, 'addon_quote_requested', 'tenant_settings', ?, ?, ?)
    `).bind(
      requestId,
      orgId,
      currentSub?.id || null,
      requestId,
      JSON.stringify({
        requested_by: claims.email,
        billing_cycle: billingCycle,
        requested_features: requestedFeatures,
        extra_terminals: extraTerminals,
        notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : '',
        quote,
      }),
      ts,
    ).run();

    return Response.json({
      ok: true,
      requestId,
      quote,
      message: 'Your add-on request has been submitted. Our team will activate it shortly.',
    });
  }

  // GST Invoice routes — also exempt from subscription block so expired owners can download invoices.
  if (path === '/api/subscription/invoices' && method === 'GET') {
    return handleListInvoices(request, env as any, orgId, memberships);
  }
  const invoiceMatch = path.match(/^\/api\/subscription\/invoices\/([^/]+)$/);
  if (invoiceMatch && method === 'GET') {
    return handleGetInvoice(request, env as any, orgId, memberships, invoiceMatch[1]);
  }

  // 6. Restaurants & Concepts
  if ((path === '/api/restaurants' || path === '/api/cloud/restaurants') && method === 'GET') {
    return handleListRestaurants(request, env, claims);
  }
  if (path === '/api/restaurants' && method === 'POST') {
    return handleCreateRestaurant(request, env, claims);
  }

  // 7. Branches (Multi-Restaurant & Location Scoped)
  if (path === '/api/branches' && method === 'GET') {
    return handleListBranches(request, env, claims, url);
  }
  if (path === '/api/branches' && method === 'POST') {
    return handleCreateBranch(request, env, claims);
  }

  // 8. Location-Scoped Memberships & RBAC
  if (path === '/api/memberships' && method === 'GET') {
    return handleListMemberships(request, env, claims, url);
  }
  if (path === '/api/memberships' && method === 'POST') {
    return handleCreateOrUpdateMembership(request, env, claims);
  }
  if (path.startsWith('/api/memberships/') && method === 'DELETE') {
    const membershipId = path.split('/').pop() || '';
    return handleRevokeMembership(request, env, claims, membershipId);
  }

  // 9. Shared Real-Time Orders
  if (path === '/api/orders' && method === 'GET') {
    return handleListOrders(request, env, claims, url, memberships);
  }
  if (path === '/api/orders' && method === 'POST') {
    return handleCreateOrder(request, env, claims, ctx);
  }
  if (path.startsWith('/api/orders/') && path.endsWith('/items') && method === 'POST') {
    const parts = path.split('/');
    const orderId = parts[parts.length - 2];
    return handleAddOrderItems(request, env, claims, orderId, ctx);
  }
  if (path.startsWith('/api/orders/') && path.endsWith('/status') && method === 'PATCH') {
    const parts = path.split('/');
    const orderId = parts[parts.length - 2];
    return handleUpdateOrderStatus(request, env, claims, orderId, ctx);
  }
  if (path.startsWith('/api/orders/') && path.endsWith('/payment') && method === 'PATCH') {
    const parts = path.split('/');
    const orderId = parts[parts.length - 2];
    return handleUpdateOrderPayment(request, env, claims, orderId);
  }
  if (path.startsWith('/api/orders/') && path.includes('/payments/') && path.endsWith('/refund') && method === 'POST') {
    const parts = path.split('/');
    // /api/orders/:orderId/payments/:paymentId/refund
    const orderId = parts[3];
    const paymentId = parts[5];
    return handleRefundCustomerPayment(request, env, claims, orderId, paymentId, ctx);
  }
  if (path.startsWith('/api/orders/') && path.endsWith('/payments') && method === 'GET') {
    const parts = path.split('/');
    const orderId = parts[parts.length - 2];
    return handleGetOrderPayments(request, env, claims, orderId);
  }
  if (path.startsWith('/api/orders/') && path.endsWith('/payments') && method === 'POST') {
    const parts = path.split('/');
    const orderId = parts[parts.length - 2];
    return handleRecordCustomerPayment(request, env, claims, orderId, ctx);
  }
  if (path.startsWith('/api/orders/') && method === 'GET') {
    const orderId = path.split('/').pop() || '';
    return handleGetOrder(request, env, claims, orderId);
  }

  // 10. Dining Tables
  if (path === '/api/tables' && method === 'GET') {
    return handleListTables(request, env, claims, url, memberships);
  }
  if (path === '/api/tables' && method === 'POST') {
    return handleCreateTable(request, env, claims);
  }
  if (path.startsWith('/api/tables/') && path.endsWith('/status') && method === 'PATCH') {
    const parts = path.split('/');
    const tableId = parts[parts.length - 2];
    return handleUpdateTableStatus(request, env, claims, tableId, ctx);
  }
  const tableActiveMatch = path.match(/^\/api\/tables\/([^/]+)\/(deactivate|reactivate)$/);
  if (tableActiveMatch && method === 'POST') {
    return handleSetTableActive(request, env, claims, decodeURIComponent(tableActiveMatch[1]), tableActiveMatch[2] === 'reactivate');
  }
  if (path.startsWith('/api/tables/') && method === 'PUT') {
    const tableId = path.split('/').pop() || '';
    return handleUpdateTable(request, env, claims, decodeURIComponent(tableId));
  }

  // 11. Kitchen Display Tickets
  if (path === '/api/kitchen/tickets' && method === 'GET') {
    return handleListKitchenTickets(request, env, claims, url, memberships);
  }
  if (path.startsWith('/api/kitchen/tickets/') && path.endsWith('/status') && method === 'PATCH') {
    const parts = path.split('/');
    const ticketId = parts[parts.length - 2];
    return handleUpdateKitchenTicketStatus(request, env, claims, ticketId, ctx);
  }

  // 12. Pairing Token Generation (Owner / Manager)
  if (path === '/api/pairing/generate' && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to generate pairing tokens' }, { status: 403 });
    }
    return handleGeneratePairing(request, env, orgId);
  }

  // 13. Analytics Overview, Inventory Valuation & Menu Engineering
  if ((path === '/api/analytics/overview' || path === '/api/cloud/overview') && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships) && !isOrgAccountant(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to view analytics' }, { status: 403 });
    }
    return handleAnalyticsOverview(request, env, orgId);
  }
  if (path === '/api/inventory/valuation' && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships) && !isOrgAccountant(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to view inventory valuation' }, { status: 403 });
    }
    return handleInventoryValuation(request, env, orgId);
  }
  if (path === '/api/analytics/menu-engineering' && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships) && !isOrgAccountant(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to view menu engineering' }, { status: 403 });
    }
    return handleMenuEngineering(request, env, orgId);
  }

  // 14. Accountant Hub
  if ((path === '/api/accountant/closures' || path === '/api/cloud/closures') && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships) && !isOrgAccountant(memberships)) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to access accounting data' }, { status: 403 });
    }
    return handleAccountantClosures(request, env, orgId);
  }
  if (path === '/api/accountant/tax-summary' && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships) && !isOrgAccountant(memberships)) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to access accounting data' }, { status: 403 });
    }
    return handleAccountantTaxSummary(request, env, orgId);
  }
  if (path === '/api/accountant/export-tally' && method === 'GET') {
    if (!isOrgOwnerOrAdmin(memberships) && !isOrgAccountant(memberships)) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to access accounting data' }, { status: 403 });
    }
    return handleTallyExport(request, env, orgId);
  }

  // 15. Master Catalog & Overrides
  if (path === '/api/addon-groups' && method === 'GET') {
    return handleListAddonGroups(env, orgId);
  }
  if (path === '/api/addon-groups' && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) return Response.json({ error: 'Forbidden: only owners and managers can modify modifiers' }, { status: 403 });
    return handleSaveAddonGroup(request, env, orgId);
  }
  const groupMatch = path.match(/^\/api\/addon-groups\/([^/]+)$/);
  if (groupMatch && method === 'PUT') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) return Response.json({ error: 'Forbidden: only owners and managers can modify modifiers' }, { status: 403 });
    return handleSaveAddonGroup(request, env, orgId, groupMatch[1]);
  }
  if (groupMatch && method === 'DELETE') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) return Response.json({ error: 'Forbidden: only owners and managers can modify modifiers' }, { status: 403 });
    return handleDeleteAddonGroup(env, orgId, groupMatch[1]);
  }
  const groupAddonsMatch = path.match(/^\/api\/addon-groups\/([^/]+)\/addons$/);
  if (groupAddonsMatch && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) return Response.json({ error: 'Forbidden: only owners and managers can modify modifiers' }, { status: 403 });
    return handleSaveAddon(request, env, orgId, groupAddonsMatch[1]);
  }
  const addonMatch = path.match(/^\/api\/addon-groups\/([^/]+)\/addons\/([^/]+)$/);
  if (addonMatch && method === 'PUT') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) return Response.json({ error: 'Forbidden: only owners and managers can modify modifiers' }, { status: 403 });
    return handleSaveAddon(request, env, orgId, addonMatch[1], addonMatch[2]);
  }
  if (addonMatch && method === 'DELETE') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) return Response.json({ error: 'Forbidden: only owners and managers can modify modifiers' }, { status: 403 });
    return handleDeleteAddon(env, orgId, addonMatch[1], addonMatch[2]);
  }
  if ((path === '/api/catalog/master' || path === '/api/cloud/catalog') && method === 'GET') {
    return handleGetMasterCatalog(request, env, orgId);
  }
  if (path === '/api/catalog/product' && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to modify master catalog' }, { status: 403 });
    }
    return handleSaveMasterProduct(request, env, orgId);
  }
  if (path === '/api/cloud/catalog/override' && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to modify branch catalog' }, { status: 403 });
    }
    const branch = await env.DB.prepare('SELECT id FROM branches WHERE organization_id = ? LIMIT 1').bind(orgId).first<{ id: string }>();
    if (!branch) {
      return Response.json({ error: 'No branch found' }, { status: 404 });
    }
    return handleSetBranchOverride(request, env, branch.id, orgId);
  }
  if (path.startsWith('/api/catalog/branch/') && path.endsWith('/override') && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to modify branch catalog' }, { status: 403 });
    }
    const parts = path.split('/');
    const branchId = parts[parts.length - 2];
    return handleSetBranchOverride(request, env, branchId, orgId);
  }
  if (path.startsWith('/api/catalog/branch/') && method === 'GET') {
    const branchId = path.split('/').pop() || '';
    return handleGetBranchCatalog(request, env, branchId, orgId);
  }

  // 16. Inventory Transfers
  if ((path === '/api/transfers' || path === '/api/cloud/transfers') && method === 'GET') {
    return handleListTransfers(request, env, orgId);
  }
  if ((path === '/api/transfers' || path === '/api/cloud/transfers') && method === 'POST') {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to create stock transfers' }, { status: 403 });
    }
    return handleCreateTransfer(request, env, orgId);
  }
  if ((path.startsWith('/api/transfers/') || path.startsWith('/api/cloud/transfers/')) && path.endsWith('/status') && (method === 'PATCH' || method === 'PUT')) {
    if (!isOrgOwnerOrAdmin(memberships) && !memberships.some((m) => m.role === 'manager')) {
      return Response.json({ error: 'Forbidden: Insufficient privileges to update stock transfers' }, { status: 403 });
    }
    const parts = path.split('/');
    const transferId = parts[parts.length - 2];
    return handleUpdateTransferStatus(request, env, transferId, orgId);
  }

  return Response.json({ error: 'Endpoint not found' }, { status: 404 });
}

async function handleSetupDemo(request: Request, env: Env): Promise<Response> {
  // Demo initialization is restricted to explicit local development/test environments.
  if (env.ENVIRONMENT !== 'development' && env.ENVIRONMENT !== 'test') {
    return Response.json(
      { error: 'Demo setup is disabled in this environment' },
      { status: 403 }
    );
  }

  // Rate limit demo initialization attempts per IP (3 per hour)
  const clientIp = getClientIp(request);
  const demoLimit = await checkRateLimit(env.DB, {
    keyPrefix: 'demo_setup_ip',
    identifier: clientIp,
    limit: DEFAULT_RATE_LIMITS.DEMO_SETUP_IP.limit,
    windowSeconds: DEFAULT_RATE_LIMITS.DEMO_SETUP_IP.windowSeconds,
  });
  if (!demoLimit.allowed) {
    return createRateLimitResponse(demoLimit);
  }

  const orgCount = await env.DB.prepare('SELECT COUNT(*) as count FROM organizations').first<{ count: number }>();
  if (orgCount && orgCount.count > 0) {
    return Response.json({ message: 'Database already initialized' });
  }

  const result = await seedDemoUsersAndWorkspace(env.DB);
  return Response.json({
    success: true,
    seededUsers: result.seededUsers,
    message: 'Demo franchise organization, branches, all role users, and catalog seeded successfully'
  });
}
