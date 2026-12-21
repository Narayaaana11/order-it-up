/**
 * Platform-level SaaS administration.
 *
 * This identity is intentionally separate from restaurant-owner accounts:
 * it uses a dedicated secret and an environment-provisioned scrypt password hash.
 * All tenant and billing metrics are read from the authoritative Cloudflare D1 database.
 */
import { Env } from './pairing';
import { handleAdminPilotRequests } from './pilot-requests';
import { retryStoredRazorpaySubscriptionWebhook } from './subscription-payments';
import { createJWT, isSecretValid, verifyJWT, verifyPassword } from '../auth';
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from '../rate-limit';
import {
  ANNUAL_BILLING_MONTHS,
  BASE_POS_MONTHLY_MINOR,
  CORE_POS_INCLUDED_ITEMS,
  EXTRA_TERMINAL_MONTHLY_MINOR,
  FEATURE_CATALOG,
  calculateFeatureQuote,
  normalizeEntitlements,
} from '../../../../shared/feature-catalog';

const PLATFORM_ADMIN_SUBJECT = 'order-it-up-platform-admin';
const PLATFORM_ADMIN_ORG = '__platform_admin__';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLATFORM_ADMIN_TOKEN_TTL_SECONDS = 60 * 60;

function configuredAdmin(env: Env): { email: string; passwordHash: string; jwtSecret: string } | null {
  const email = typeof env.PLATFORM_ADMIN_EMAIL === 'string' ? env.PLATFORM_ADMIN_EMAIL.trim().toLowerCase() : '';
  const passwordHash = typeof env.PLATFORM_ADMIN_PASSWORD_HASH === 'string' ? env.PLATFORM_ADMIN_PASSWORD_HASH.trim() : '';
  const jwtSecret = env.PLATFORM_ADMIN_JWT_SECRET || '';

  if (
    !EMAIL_REGEX.test(email) ||
    !passwordHash.startsWith('scrypt$') ||
    !isSecretValid(jwtSecret) ||
    !isSecretValid(env.JWT_SECRET) ||
    jwtSecret === env.JWT_SECRET
  ) {
    return null;
  }

  return { email, passwordHash, jwtSecret };
}

async function handlePlatformAdminLogin(request: Request, env: Env): Promise<Response> {
  const admin = configuredAdmin(env);
  if (!admin) {
    return Response.json({
      error: 'Platform admin is not configured. Provision PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD_HASH and a dedicated PLATFORM_ADMIN_JWT_SECRET.',
      code: 'PLATFORM_ADMIN_NOT_CONFIGURED',
    }, { status: 503 });
  }

  const ip = getClientIp(request);
  const ipLimit = await checkRateLimit(env.DB, {
    keyPrefix: 'platform_admin_login_ip',
    identifier: ip,
    limit: 20,
    windowSeconds: 15 * 60,
  });
  if (!ipLimit.allowed) return createRateLimitResponse(ipLimit);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid login payload' }, { status: 400 });
  }

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!email || !password || password.length > 128) {
    return Response.json({ error: 'Email and password are required' }, { status: 400 });
  }

  const accountLimit = await checkRateLimit(env.DB, {
    keyPrefix: 'platform_admin_login_account',
    identifier: email,
    limit: 5,
    windowSeconds: 15 * 60,
  });
  if (!accountLimit.allowed) return createRateLimitResponse(accountLimit);

  if (email !== admin.email) {
    // Perform a password derivation for unknown accounts as well, reducing timing-based enumeration.
    await verifyPassword(password, admin.passwordHash);
    await env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'platform_admin.login_failed', NULL, ?, NULL, ?, ?)
    `).bind(crypto.randomUUID(), email, 'Failed platform admin login attempt (unknown email).', JSON.stringify({ ip }), new Date().toISOString()).run().catch(() => {});
    return Response.json({ error: 'Invalid credentials' }, { status: 401 });
  }

  const verification = await verifyPassword(password, admin.passwordHash);
  if (!verification.valid) {
    await env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'platform_admin.login_failed', NULL, ?, NULL, ?, ?)
    `).bind(crypto.randomUUID(), admin.email, 'Failed platform admin login attempt (invalid password).', JSON.stringify({ ip }), new Date().toISOString()).run().catch(() => {});
    return Response.json({ error: 'Invalid credentials' }, { status: 401 });
  }

  await env.DB.prepare(`
    INSERT INTO platform_admin_audit_log
      (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
    VALUES (?, ?, 'platform_admin.login_succeeded', NULL, ?, NULL, ?, ?)
  `).bind(crypto.randomUUID(), admin.email, 'Platform admin signed in.', JSON.stringify({ ip }), new Date().toISOString()).run().catch(() => {});

  const token = await createJWT({
    sub: PLATFORM_ADMIN_SUBJECT,
    org: PLATFORM_ADMIN_ORG,
    email: admin.email,
    role: 'owner',
    branch: null,
    exp: Math.floor(Date.now() / 1000) + PLATFORM_ADMIN_TOKEN_TTL_SECONDS,
  }, admin.jwtSecret);

  return Response.json({
    token,
    token_type: 'Bearer',
    expires_in: PLATFORM_ADMIN_TOKEN_TTL_SECONDS,
    admin: { email: admin.email, role: 'platform_admin' },
  });
}

async function verifyPlatformAdmin(request: Request, env: Env): Promise<{ email: string } | null> {
  const admin = configuredAdmin(env);
  if (!admin) return null;

  const header = request.headers.get('Authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;

  const claims = await verifyJWT(token, admin.jwtSecret);
  if (
    !claims ||
    claims.sub !== PLATFORM_ADMIN_SUBJECT ||
    claims.org !== PLATFORM_ADMIN_ORG ||
    claims.email !== admin.email ||
    claims.role !== 'owner'
  ) {
    return null;
  }

  return { email: admin.email };
}

function migrationRequired(): Response {
  return Response.json({
    error: 'Platform administration schema is not available. Apply D1 migration 0008 before enabling this API.',
    code: 'PLATFORM_ADMIN_SCHEMA_NOT_READY',
  }, { status: 503 });
}

async function handleOverview(env: Env): Promise<Response> {
  try {
    const now = new Date();
    const dateFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const [tenantTotals, branchTotals, terminalTotals, userTotals, orderTotals, gmvRows, mrrRows, dailyRows, planMrrRows, newPilots, expiringTrials] = await Promise.all([
      env.DB.prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN account_status = 'active' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN account_status = 'suspended' THEN 1 ELSE 0 END) AS suspended,
          SUM(CASE WHEN account_status = 'closed' THEN 1 ELSE 0 END) AS closed
        FROM organizations
      `).first<any>(),
      env.DB.prepare('SELECT COUNT(*) AS total FROM branches').first<any>(),
      env.DB.prepare('SELECT COUNT(*) AS total FROM terminals').first<any>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM cloud_users WHERE status = 'active'").first<any>(),
      env.DB.prepare(`
        SELECT COUNT(*) AS total
        FROM synced_orders
        WHERE ordered_at >= ? AND status != 'cancelled'
      `).bind(dateFrom).first<any>(),
      env.DB.prepare(`
        SELECT o.currency, COUNT(so.id) AS orders, COALESCE(SUM(so.grand_total), 0) AS gmv
        FROM synced_orders so
        JOIN organizations o ON o.id = so.organization_id
        WHERE so.ordered_at >= ? AND so.status != 'cancelled'
        GROUP BY o.currency
        ORDER BY o.currency
      `).bind(dateFrom).all<any>(),
      env.DB.prepare(`
        SELECT currency,
          ROUND(SUM(CASE WHEN status = 'active'
            THEN CASE WHEN billing_cycle = 'yearly' THEN amount_minor / 12.0 ELSE amount_minor END
            ELSE 0 END)) AS mrr_minor
        FROM organization_subscriptions
        GROUP BY currency
        ORDER BY currency
      `).all<any>(),
      env.DB.prepare(`
        SELECT substr(so.ordered_at, 1, 10) AS day, COUNT(so.id) AS orders, COALESCE(SUM(so.grand_total), 0) AS gmv
        FROM synced_orders so
        WHERE so.ordered_at >= ? AND so.status != 'cancelled'
        GROUP BY substr(so.ordered_at, 1, 10)
        ORDER BY day ASC
      `).bind(dateFrom).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare(`
        SELECT plan_code,
          ROUND(SUM(CASE WHEN status = 'active'
            THEN CASE WHEN billing_cycle = 'yearly' THEN amount_minor / 12.0 ELSE amount_minor END
            ELSE 0 END)) AS mrr_minor
        FROM organization_subscriptions
        GROUP BY plan_code
      `).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare("SELECT COUNT(*) AS total FROM pilot_access_requests WHERE status = 'new'").first<any>().catch(() => ({ total: 0 })),
      env.DB.prepare("SELECT COUNT(*) AS total FROM organization_subscriptions WHERE status = 'trial' AND trial_ends_at IS NOT NULL AND trial_ends_at <= ?")
        .bind(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()).first<any>().catch(() => ({ total: 0 })),
    ]);

    const trials = await env.DB.prepare("SELECT COUNT(*) AS total FROM organization_subscriptions WHERE status = 'trial'").first<any>();

    return Response.json({
      generated_at: now.toISOString(),
      tenants: {
        total: Number(tenantTotals?.total || 0),
        active: Number(tenantTotals?.active || 0),
        suspended: Number(tenantTotals?.suspended || 0),
        closed: Number(tenantTotals?.closed || 0),
        trial: Number(trials?.total || 0),
        expiring_trials_7d: Number(expiringTrials?.total || 0),
      },
      new_pilot_requests: Number(newPilots?.total || 0),
      infrastructure: {
        branches: Number(branchTotals?.total || 0),
        terminals: Number(terminalTotals?.total || 0),
        active_users: Number(userTotals?.total || 0),
      },
      last_30_days: {
        orders: Number(orderTotals?.total || 0),
        gross_merchandise_value_by_currency: (gmvRows.results || []).map((row: any) => ({
          currency: row.currency,
          amount: Number(row.gmv || 0),
          orders: Number(row.orders || 0),
        })),
        daily_series: (dailyRows.results || []).map((row: any) => ({
          day: row.day,
          orders: Number(row.orders || 0),
          gmv: Number(row.gmv || 0),
        })),
      },
      monthly_recurring_revenue_by_currency: (mrrRows.results || []).map((row: any) => ({
        currency: row.currency,
        amount_minor: Number(row.mrr_minor || 0),
        amount: Number(row.mrr_minor || 0) / 100,
      })),
      mrr_by_plan: (planMrrRows.results || []).map((row: any) => ({
        plan_code: row.plan_code || 'starter',
        amount_minor: Number(row.mrr_minor || 0),
        amount: Number(row.mrr_minor || 0) / 100,
      })),
      data_source: 'cloudflare_d1',
      currency_note: 'Amounts are grouped by currency. No cross-currency conversion is performed.',
    });
  } catch (error) {
    console.error('[PlatformAdmin] Overview query failed; apply/check migration 0008:', error);
    return migrationRequired();
  }
}

async function handleListPlans(env: Env): Promise<Response> {
  try {
    const result = await env.DB.prepare(`
      SELECT code, name, currency, monthly_price_minor, yearly_price_minor,
             entitlements_json, is_active, sort_order
      FROM saas_plans
      ORDER BY sort_order ASC, code ASC
    `).all<any>();

    const plans = (result.results || []).map((row: any) => {
      let entitlements: Record<string, unknown> = {};
      try {
        entitlements = JSON.parse(row.entitlements_json || '{}');
      } catch {
        entitlements = {};
      }
      return {
        code: row.code,
        name: row.name,
        currency: row.currency,
        monthly_price_minor: Number(row.monthly_price_minor),
        yearly_price_minor: Number(row.yearly_price_minor),
        monthly_price: Number(row.monthly_price_minor) / 100,
        yearly_price: Number(row.yearly_price_minor) / 100,
        entitlements,
        active: Boolean(row.is_active),
      };
    });

    return Response.json({ plans, data_source: 'cloudflare_d1' });
  } catch (error) {
    console.error('[PlatformAdmin] Plan catalogue query failed:', error);
    return migrationRequired();
  }
}

async function handleListTenants(url: URL, env: Env): Promise<Response> {
  const query = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const status = (url.searchParams.get('status') || '').trim().toLowerCase();
  const plan = (url.searchParams.get('plan') || '').trim().toLowerCase();
  const rawLimit = Number(url.searchParams.get('limit') || 25);
  const rawOffset = Number(url.searchParams.get('offset') || 0);

  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100 ||
      !Number.isInteger(rawOffset) || rawOffset < 0 ||
      (status && !['active', 'suspended', 'closed'].includes(status)) ||
      (plan && !['starter', 'pro', 'enterprise'].includes(plan))) {
    return Response.json({ error: 'Invalid tenant list filters or pagination values' }, { status: 400 });
  }

  const conditions: string[] = [];
  const binds: any[] = [];
  if (query) {
    conditions.push('(o.id LIKE ? OR o.name LIKE ? OR COALESCE(o.legal_name, \'\') LIKE ?)');
    binds.push(`%${query}%`, `%${query}%`, `%${query}%`);
  }
  if (status) {
    conditions.push('o.account_status = ?');
    binds.push(status);
  }
  if (plan) {
    conditions.push('s.plan_code = ?');
    binds.push(plan);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [count, rows] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS total FROM organizations o LEFT JOIN organization_subscriptions s ON s.organization_id = o.id ${where}`)
        .bind(...binds).first<any>(),
      env.DB.prepare(`
        SELECT o.id, o.name, o.legal_name, o.country, o.currency, o.timezone,
               o.account_status, o.created_at, o.updated_at,
               s.plan_code, s.status AS subscription_status, s.billing_cycle,
               s.currency AS subscription_currency, s.amount_minor, s.trial_ends_at,
               s.current_period_start, s.current_period_end, s.cancel_at_period_end,
               (SELECT COUNT(*) FROM branches b WHERE b.organization_id = o.id) AS branch_count,
               (SELECT COUNT(*) FROM terminals t WHERE t.organization_id = o.id) AS terminal_count,
               (SELECT COUNT(*) FROM cloud_users u WHERE u.organization_id = o.id AND u.status = 'active') AS active_user_count,
               (SELECT MAX(t.last_seen_at) FROM terminals t WHERE t.organization_id = o.id) AS last_terminal_seen_at
        FROM organizations o
        LEFT JOIN organization_subscriptions s ON s.organization_id = o.id
        ${where}
        ORDER BY o.created_at DESC, o.id ASC
        LIMIT ? OFFSET ?
      `).bind(...binds, rawLimit, rawOffset).all<any>(),
    ]);

    return Response.json({
      tenants: rows.results || [],
      pagination: {
        limit: rawLimit,
        offset: rawOffset,
        total: Number(count?.total || 0),
      },
      data_source: 'cloudflare_d1',
    });
  } catch (error) {
    console.error('[PlatformAdmin] Tenant directory query failed:', error);
    return migrationRequired();
  }
}

async function handleTenantDetail(tenantId: string, env: Env): Promise<Response> {
  if (!tenantId || tenantId.length > 128) {
    return Response.json({ error: 'Invalid tenant identifier' }, { status: 400 });
  }

  try {
    const [tenant, branches, terminals, users] = await Promise.all([
      env.DB.prepare(`
        SELECT o.id, o.name, o.legal_name, o.tax_number, o.country, o.currency, o.timezone,
               o.account_status, o.created_at, o.updated_at,
               s.plan_code, s.status AS subscription_status, s.billing_cycle,
               s.currency AS subscription_currency, s.amount_minor, s.trial_ends_at,
               s.current_period_start, s.current_period_end, s.provider,
               s.provider_subscription_id, s.cancel_at_period_end,
               s.entitlements_override_json, s.quote_notes
        FROM organizations o
        LEFT JOIN organization_subscriptions s ON s.organization_id = o.id
        WHERE o.id = ?
      `).bind(tenantId).first<any>(),
      env.DB.prepare('SELECT id, code, name, status, address, phone, email, created_at FROM branches WHERE organization_id = ? ORDER BY created_at')
        .bind(tenantId).all<any>(),
      env.DB.prepare('SELECT id, branch_id, terminal_name, last_seen_at, app_version, created_at FROM terminals WHERE organization_id = ? ORDER BY created_at')
        .bind(tenantId).all<any>(),
      env.DB.prepare("SELECT id, email, name, role, assigned_branch_id, status, last_login_at, created_at FROM cloud_users WHERE organization_id = ? ORDER BY created_at")
        .bind(tenantId).all<any>(),
    ]);

    if (!tenant) return Response.json({ error: 'Tenant not found' }, { status: 404 });

    let parsedOverride: unknown = null;
    if (tenant.entitlements_override_json) {
      try { parsedOverride = JSON.parse(tenant.entitlements_override_json); } catch { parsedOverride = null; }
    }
    const planFallback = tenant.plan_code === 'enterprise' || tenant.plan_code === 'pro' || tenant.plan_code === 'starter'
      ? tenant.plan_code
      : 'starter';
    const entitlements = normalizeEntitlements(parsedOverride, planFallback);
    const quote = calculateFeatureQuote({
      entitlements,
      billingCycle: tenant.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
      customAmountMinor: typeof tenant.amount_minor === 'number' && parsedOverride ? tenant.amount_minor : null,
    });

    return Response.json({
      tenant,
      entitlements,
      quote,
      branches: branches.results || [],
      terminals: terminals.results || [],
      users: users.results || [],
      data_source: 'cloudflare_d1',
    });
  } catch (error) {
    console.error('[PlatformAdmin] Tenant detail query failed:', error);
    return migrationRequired();
  }
}


async function parseAdminJson(request: Request): Promise<any> {
  try { return await request.json(); }
  catch { return null; }
}

function validReason(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 10 && value.trim().length <= 500;
}

async function handleListSaasPaymentWebhookEvents(url: URL, env: Env): Promise<Response> {
  const rawLimit = Number(url.searchParams.get('limit') || 25);
  const rawOffset = Number(url.searchParams.get('offset') || 0);
  const status = url.searchParams.get('status') || '';
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100 ||
      !Number.isInteger(rawOffset) || rawOffset < 0 || rawOffset > 1_000_000 ||
      (status && !['received', 'processed', 'ignored', 'failed'].includes(status))) {
    return Response.json({ error: 'Invalid webhook event filter or pagination' }, { status: 400 });
  }
  const where = status ? 'WHERE status = ?' : '';
  const countStatement = env.DB.prepare(`SELECT COUNT(*) AS total FROM saas_payment_webhook_events ${where}`);
  const listStatement = env.DB.prepare(`
    SELECT id, provider_event_id, event_type, provider_order_id, provider_payment_id,
           status, error_code, received_at, processed_at
    FROM saas_payment_webhook_events ${where}
    ORDER BY received_at DESC, id DESC LIMIT ? OFFSET ?
  `);
  const count = status ? await countStatement.bind(status).first<{ total: number }>() : await countStatement.first<{ total: number }>();
  const result = status
    ? await listStatement.bind(status, rawLimit, rawOffset).all()
    : await listStatement.bind(rawLimit, rawOffset).all();
  return Response.json({
    events: result.results || [],
    pagination: { total: Number(count?.total || 0), limit: rawLimit, offset: rawOffset },
    data_source: 'cloudflare_d1',
  });
}

async function handleRetrySaasPaymentWebhook(
  request: Request,
  env: Env,
  actorEmail: string,
  eventId: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!validReason(reason)) return Response.json({ error: 'A retry reason between 10 and 500 characters is required' }, { status: 400 });
  const event = await env.DB.prepare(`
    SELECT id, status, provider_event_id, provider_order_id, provider_payment_id
    FROM saas_payment_webhook_events WHERE id = ?
  `).bind(eventId).first<any>();
  if (!event) return Response.json({ error: 'Webhook event not found' }, { status: 404 });

  const auditId = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(`
    INSERT INTO platform_admin_audit_log
      (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
    VALUES (?, ?, 'billing.webhook.retry.requested', NULL, ?, ?, ?, ?)
  `).bind(auditId, actorEmail, reason,
    JSON.stringify({ event_id: event.provider_event_id, status: event.status, order_id: event.provider_order_id, payment_id: event.provider_payment_id }),
    JSON.stringify({ status: 'retry_requested' }), now).run();

  const response = await retryStoredRazorpaySubscriptionWebhook(env, eventId);
  const result = await response.clone().json().catch(() => ({})) as { error?: string; ok?: boolean };
  await env.DB.prepare(`
    UPDATE platform_admin_audit_log SET after_json = ? WHERE id = ?
  `).bind(JSON.stringify({ http_status: response.status, ok: result.ok === true, error: result.error || null }), auditId).run();
  return response;
}

async function handleUpdateTenantAccountStatus(
  request: Request,
  env: Env,
  actorEmail: string,
  organizationId: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const nextStatus = typeof body?.account_status === 'string' ? body.account_status : '';
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!['active', 'suspended', 'closed'].includes(nextStatus) || !validReason(reason)) {
    return Response.json({
      error: 'account_status must be active, suspended or closed, and a reason of at least 10 characters is required.',
    }, { status: 400 });
  }

  const current = await env.DB.prepare(
    'SELECT id, name, account_status FROM organizations WHERE id = ?'
  ).bind(organizationId).first<any>();
  if (!current) return Response.json({ error: 'Tenant not found' }, { status: 404 });

  if (current.account_status === nextStatus) {
    return Response.json({ ok: true, changed: false, tenant: current, message: 'Account status is already set to this value.' });
  }

  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const before = { account_status: current.account_status };
  const after = { account_status: nextStatus };
  await env.DB.batch([
    env.DB.prepare('UPDATE organizations SET account_status = ?, updated_at = ? WHERE id = ?')
      .bind(nextStatus, now, organizationId),
    env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'tenant.account_status.changed', ?, ?, ?, ?, ?)
    `).bind(auditId, actorEmail, organizationId, reason, JSON.stringify(before), JSON.stringify(after), now),
  ]);

  return Response.json({
    ok: true,
    changed: true,
    tenant: { id: current.id, name: current.name, account_status: nextStatus },
    audit_id: auditId,
  });
}

async function handleUpdateTenantSubscription(
  request: Request,
  env: Env,
  actorEmail: string,
  organizationId: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  const planCode = typeof body?.plan_code === 'string' ? body.plan_code.trim().toLowerCase() : '';
  const billingCycle = body?.billing_cycle === 'yearly' ? 'yearly' : body?.billing_cycle === 'monthly' ? 'monthly' : '';
  const requestedStatus = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : '';

  if (!planCode || !validReason(reason) ||
      (requestedStatus && !['trial', 'active', 'past_due', 'grace_period', 'suspended', 'cancelled', 'expired'].includes(requestedStatus))) {
    return Response.json({
      error: 'A valid plan_code and a reason of at least 10 characters are required. Subscription status must be a supported lifecycle state.',
    }, { status: 400 });
  }

  const [organization, plan] = await Promise.all([
    env.DB.prepare('SELECT id, name, account_status FROM organizations WHERE id = ?')
      .bind(organizationId).first<any>(),
    env.DB.prepare('SELECT code, name, currency, monthly_price_minor, yearly_price_minor, is_active FROM saas_plans WHERE code = ?')
      .bind(planCode).first<any>(),
  ]);
  if (!organization) return Response.json({ error: 'Tenant not found' }, { status: 404 });
  if (!plan || Number(plan.is_active) !== 1) return Response.json({ error: 'Subscription plan not found or inactive' }, { status: 404 });

  const current = await env.DB.prepare(
    'SELECT * FROM organization_subscriptions WHERE organization_id = ?'
  ).bind(organizationId).first<any>();

  const cycle = billingCycle || current?.billing_cycle || 'monthly';
  const hasEntitlementsPayload = body?.entitlements && typeof body.entitlements === 'object' && !Array.isArray(body.entitlements);
  const customAmountMinor = typeof body?.custom_amount_minor === 'number' && Number.isSafeInteger(body.custom_amount_minor) && body.custom_amount_minor >= 0
    ? body.custom_amount_minor
    : null;
  const quoteNotes = typeof body?.quote_notes === 'string' ? body.quote_notes.trim().slice(0, 500) : (current?.quote_notes || null);

  let entitlementsOverrideJson: string | null = current?.entitlements_override_json || null;
  let resolvedEntitlements = normalizeEntitlements(
    current?.entitlements_override_json ? JSON.parse(current.entitlements_override_json) : null,
    planCode === 'enterprise' || planCode === 'pro' || planCode === 'starter' ? planCode : 'starter',
  );
  let amountMinor = Number(cycle === 'yearly' ? plan.yearly_price_minor : plan.monthly_price_minor);

  if (hasEntitlementsPayload) {
    resolvedEntitlements = normalizeEntitlements(
      body.entitlements,
      planCode === 'enterprise' || planCode === 'pro' || planCode === 'starter' ? planCode : 'starter',
    );
    entitlementsOverrideJson = JSON.stringify(resolvedEntitlements);
    const quote = calculateFeatureQuote({
      entitlements: resolvedEntitlements,
      billingCycle: cycle,
      customAmountMinor,
    });
    amountMinor = quote.effectiveAmountMinor;
  } else if (customAmountMinor !== null) {
    amountMinor = customAmountMinor;
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    return Response.json({ error: 'The selected plan has an invalid stored price.' }, { status: 500 });
  }

  const nextStatus = requestedStatus || current?.status || 'trial';
  // A platform-admin override must never impersonate a provider-confirmed payment.
  // Only a payment verification/webhook may transition a non-active subscription to active.
  if (nextStatus === 'active' && current?.status !== 'active') {
    return Response.json({
      error: 'Paid subscription activation requires verified billing-provider settlement. This admin endpoint cannot mark an unpaid subscription as active.',
      code: 'PAYMENT_VERIFICATION_REQUIRED',
    }, { status: 409 });
  }

  const now = new Date().toISOString();
  const subscriptionId = current?.id || crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const trialEndsAt = nextStatus === 'trial'
    ? (current?.status === 'trial' && current?.trial_ends_at
      ? current.trial_ends_at
      : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString())
    : (current?.trial_ends_at || null);

  const before = current ? {
    plan_code: current.plan_code,
    status: current.status,
    billing_cycle: current.billing_cycle,
    currency: current.currency,
    amount_minor: current.amount_minor,
    entitlements_override_json: current.entitlements_override_json || null,
  } : null;
  const after = {
    plan_code: planCode,
    status: nextStatus,
    billing_cycle: cycle,
    currency: plan.currency,
    amount_minor: amountMinor,
    entitlements: resolvedEntitlements,
    quote_notes: quoteNotes,
  };

  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO organization_subscriptions
        (id, organization_id, plan_code, status, billing_cycle, currency, amount_minor,
         entitlements_override_json, quote_notes,
         trial_ends_at, current_period_start, current_period_end, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        plan_code = excluded.plan_code,
        status = excluded.status,
        billing_cycle = excluded.billing_cycle,
        currency = excluded.currency,
        amount_minor = excluded.amount_minor,
        entitlements_override_json = excluded.entitlements_override_json,
        quote_notes = excluded.quote_notes,
        trial_ends_at = excluded.trial_ends_at,
        updated_at = excluded.updated_at
    `).bind(
      subscriptionId, organizationId, planCode, nextStatus, cycle, plan.currency,
      amountMinor, entitlementsOverrideJson, quoteNotes, trialEndsAt, current?.current_period_start || null,
      current?.current_period_end || null, current?.created_at || now, now,
    ),
    env.DB.prepare(`
      INSERT INTO subscription_events
        (id, organization_id, subscription_id, event_type, source, event_json, created_at)
      VALUES (?, ?, ?, ?, 'platform_admin_manual_override', ?, ?)
    `).bind(
      eventId, organizationId, subscriptionId,
      current ? 'admin_subscription_changed' : 'admin_trial_created',
      JSON.stringify({ before, after, reason }), now,
    ),
    env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'tenant.subscription.changed', ?, ?, ?, ?, ?)
    `).bind(auditId, actorEmail, organizationId, reason, JSON.stringify(before), JSON.stringify(after), now),
  ]);

  // Push real-time entitlement update to all connected POS/KDS/Waiter terminals
  if (env.REALTIME_HUB) {
    try {
      const branches = await env.DB.prepare(
        'SELECT id FROM branches WHERE organization_id = ?'
      ).bind(organizationId).all<{ id: string }>();
      const branchIds = Array.from(new Set(['__org__', ...(branches.results || []).map((b) => b.id)]));
      const eventPayload = {
        type: 'entitlements.updated',
        orgId: organizationId,
        entityId: subscriptionId,
        payload: {
          plan: planCode,
          status: nextStatus,
          billing_cycle: cycle,
          amount_minor: amountMinor,
          entitlements: resolvedEntitlements,
        },
        timestamp: now,
      };
      await Promise.allSettled(
        branchIds.map((branchId) => {
          const stub = env.REALTIME_HUB!.get(env.REALTIME_HUB!.idFromName(`${organizationId}:${branchId}`));
          return stub.fetch('https://realtime-hub.internal/broadcast', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...eventPayload, branchId }),
          });
        }),
      );
    } catch (rtError) {
      console.warn('[PlatformAdmin] RealtimeHub entitlement broadcast failed (non-fatal):', rtError);
    }
  }

  return Response.json({
    ok: true,
    tenant: { id: organization.id, name: organization.name, subscription: after },
    audit_id: auditId,
    event_id: eventId,
    note: nextStatus === 'active'
      ? 'Existing provider-confirmed active subscription retained; plan price snapshot updated.'
      : 'No payment was recorded or verified by this administrative change.',
  });
}

async function handleListPlatformAuditLogs(url: URL, env: Env): Promise<Response> {
  const query = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const action = (url.searchParams.get('action') || '').trim().slice(0, 80);
  const rawLimit = Number(url.searchParams.get('limit') || 25);
  const rawOffset = Number(url.searchParams.get('offset') || 0);

  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100 ||
      !Number.isInteger(rawOffset) || rawOffset < 0) {
    return Response.json({ error: 'Invalid audit log pagination parameters' }, { status: 400 });
  }

  const conditions: string[] = [];
  const binds: any[] = [];
  if (query) {
    conditions.push('(l.actor_email LIKE ? OR COALESCE(l.reason, \'\') LIKE ? OR COALESCE(o.name, \'\') LIKE ? OR COALESCE(l.organization_id, \'\') LIKE ?)');
    binds.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`);
  }
  if (action) {
    conditions.push('l.action = ?');
    binds.push(action);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [count, rows] = await Promise.all([
      env.DB.prepare(`
        SELECT COUNT(*) AS total
        FROM platform_admin_audit_log l
        LEFT JOIN organizations o ON o.id = l.organization_id
        ${where}
      `).bind(...binds).first<any>(),
      env.DB.prepare(`
        SELECT l.id, l.actor_email, l.action, l.organization_id,
               o.name AS organization_name, l.reason, l.before_json, l.after_json, l.created_at
        FROM platform_admin_audit_log l
        LEFT JOIN organizations o ON o.id = l.organization_id
        ${where}
        ORDER BY l.created_at DESC
        LIMIT ? OFFSET ?
      `).bind(...binds, rawLimit, rawOffset).all<any>(),
    ]);

    return Response.json({
      logs: rows.results || [],
      pagination: {
        limit: rawLimit,
        offset: rawOffset,
        total: Number(count?.total || 0),
      },
      data_source: 'cloudflare_d1',
    });
  } catch (error) {
    console.error('[PlatformAdmin] Audit log query failed:', error);
    return migrationRequired();
  }
}

async function handleListFeatureCatalog(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(`
      SELECT key, name, description, category, monthly_price_minor, yearly_price_minor, is_active, sort_order, updated_at
      FROM saas_feature_catalog
      ORDER BY sort_order ASC, key ASC
    `).all<any>();
    const results = rows.results || [];
    if (results.length > 0) {
      return Response.json({
        base_monthly_minor: BASE_POS_MONTHLY_MINOR,
        extra_terminal_monthly_minor: EXTRA_TERMINAL_MONTHLY_MINOR,
        annual_billing_months: ANNUAL_BILLING_MONTHS,
        core_included: CORE_POS_INCLUDED_ITEMS,
        features: results.map((r) => ({
          key: r.key,
          name: r.name,
          description: r.description,
          category: r.category,
          monthlyPriceMinor: Number(r.monthly_price_minor),
          yearlyPriceMinor: Number(r.yearly_price_minor),
          isActive: Number(r.is_active) === 1,
          updatedAt: r.updated_at,
        })),
        data_source: 'cloudflare_d1',
      });
    }
  } catch {
    // Fallback to static catalog if migration 0030 is not yet applied
  }

  return Response.json({
    base_monthly_minor: BASE_POS_MONTHLY_MINOR,
    extra_terminal_monthly_minor: EXTRA_TERMINAL_MONTHLY_MINOR,
    annual_billing_months: ANNUAL_BILLING_MONTHS,
    core_included: CORE_POS_INCLUDED_ITEMS,
    features: FEATURE_CATALOG.map((f) => ({
      ...f,
      yearlyPriceMinor: f.monthlyPriceMinor * ANNUAL_BILLING_MONTHS,
      isActive: true,
    })),
    data_source: 'static_fallback',
  });
}

async function handleUpdateFeatureCatalogItem(
  request: Request,
  env: Env,
  actorEmail: string,
  featureKey: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  const monthlyPriceMinor = Number(body?.monthly_price_minor);
  const isActive = body?.is_active === false ? 0 : 1;

  if (!FEATURE_CATALOG.some((f) => f.key === featureKey)) {
    return Response.json({ error: 'Unknown feature key' }, { status: 404 });
  }
  if (!validReason(reason) || !Number.isSafeInteger(monthlyPriceMinor) || monthlyPriceMinor < 0) {
    return Response.json({
      error: 'A non-negative integer monthly_price_minor and a reason of at least 10 characters are required.',
    }, { status: 400 });
  }

  try {
    const current = await env.DB.prepare(
      'SELECT key, monthly_price_minor, yearly_price_minor, is_active FROM saas_feature_catalog WHERE key = ?'
    ).bind(featureKey).first<any>();
    if (!current) return migrationRequired();

    const yearlyPriceMinor = monthlyPriceMinor * ANNUAL_BILLING_MONTHS;
    const now = new Date().toISOString();
    const auditId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(`
        UPDATE saas_feature_catalog
        SET monthly_price_minor = ?, yearly_price_minor = ?, is_active = ?, updated_at = ?
        WHERE key = ?
      `).bind(monthlyPriceMinor, yearlyPriceMinor, isActive, now, featureKey),
      env.DB.prepare(`
        INSERT INTO platform_admin_audit_log
          (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
        VALUES (?, ?, 'feature_catalog.updated', NULL, ?, ?, ?, ?)
      `).bind(
        auditId,
        actorEmail,
        reason,
        JSON.stringify(current),
        JSON.stringify({ key: featureKey, monthly_price_minor: monthlyPriceMinor, yearly_price_minor: yearlyPriceMinor, is_active: isActive === 1 }),
        now,
      ),
    ]);

    return Response.json({
      ok: true,
      feature: {
        key: featureKey,
        monthlyPriceMinor,
        yearlyPriceMinor,
        isActive: isActive === 1,
      },
      audit_id: auditId,
    });
  } catch (error) {
    console.error('[PlatformAdmin] Feature catalog update failed:', error);
    return migrationRequired();
  }
}

async function handleListIncidents(env: Env): Promise<Response> {
  try {
    const staleCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [staleTerminals, failedWebhooks, restrictedOrgs] = await Promise.all([
      env.DB.prepare(`
        SELECT t.id, t.terminal_name, t.app_version, t.last_seen_at,
               o.id AS organization_id, o.name AS organization_name, b.name AS branch_name
        FROM terminals t
        JOIN organizations o ON o.id = t.organization_id
        LEFT JOIN branches b ON b.id = t.branch_id
        WHERE t.last_seen_at IS NULL OR t.last_seen_at < ?
        ORDER BY COALESCE(t.last_seen_at, '') ASC
        LIMIT 50
      `).bind(staleCutoff).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare(`
        SELECT w.id, w.provider_event_id, w.event_type, w.status,
               w.error_code AS error_message, w.provider_order_id AS organization_name,
               w.received_at AS created_at
        FROM saas_payment_webhook_events w
        WHERE w.status IN ('failed', 'received')
        ORDER BY w.received_at DESC
        LIMIT 30
      `).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare(`
        SELECT o.id, o.name, o.account_status, s.status AS subscription_status,
               s.plan_code, s.grace_period_end, s.updated_at
        FROM organizations o
        LEFT JOIN organization_subscriptions s ON s.organization_id = o.id
        WHERE o.account_status != 'active' OR s.status IN ('past_due', 'grace_period', 'suspended', 'expired')
        ORDER BY o.updated_at DESC
        LIMIT 30
      `).all<any>().catch(() => ({ results: [] })),
    ]);

    let overrides: Record<string, string> = {};
    try {
      const overrideRows = await env.DB.prepare(
        'SELECT incident_id, status FROM platform_incident_overrides'
      ).all<any>();
      for (const row of overrideRows.results || []) {
        overrides[row.incident_id] = row.status;
      }
    } catch {
      overrides = {};
    }

    return Response.json({
      generated_at: new Date().toISOString(),
      stale_terminals: staleTerminals.results || [],
      failed_webhooks: failedWebhooks.results || [],
      restricted_organizations: restrictedOrgs.results || [],
      incident_overrides: overrides,
      data_source: 'cloudflare_d1',
    });
  } catch (error) {
    console.error('[PlatformAdmin] Incident monitor query failed:', error);
    return migrationRequired();
  }
}

async function handleUpdateIncidentStatus(
  request: Request,
  env: Env,
  actorEmail: string,
  incidentId: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const status = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : '';
  if (!['investigating', 'identified', 'resolved'].includes(status)) {
    return Response.json({ error: 'Invalid incident status' }, { status: 400 });
  }
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO platform_incident_overrides (incident_id, status, updated_by, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(incident_id) DO UPDATE SET
        status = excluded.status,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `).bind(incidentId, status, actorEmail, now),
    env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, ?, NULL, ?, NULL, ?, ?)
    `).bind(
      auditId,
      actorEmail,
      `incident.status_${status}`,
      `Updated incident ${incidentId} to ${status}`,
      JSON.stringify({ incident_id: incidentId, status }),
      now,
    ),
  ]);
  return Response.json({ ok: true, incident_id: incidentId, status, audit_id: auditId });
}

async function handleListInvoices(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(`
      SELECT p.id, p.organization_id, o.name AS organization_name,
             p.amount_minor, p.currency, p.status, p.provider,
             p.created_at, p.paid_at
      FROM saas_subscription_payment_orders p
      LEFT JOIN organizations o ON o.id = p.organization_id
      ORDER BY p.created_at DESC
      LIMIT 50
    `).all<any>();
    return Response.json({ invoices: rows.results || [], data_source: 'cloudflare_d1' });
  } catch (error) {
    console.error('[PlatformAdmin] Invoices query failed:', error);
    return Response.json({ invoices: [], data_source: 'cloudflare_d1_empty' });
  }
}

async function handleListTeamMembers(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(`
      SELECT id, name, email, role, status, mfa_enabled, last_active_at, created_at
      FROM platform_team_members
      ORDER BY created_at ASC
    `).all<any>();
    return Response.json({ members: rows.results || [], data_source: 'cloudflare_d1' });
  } catch (error) {
    console.error('[PlatformAdmin] Team members query failed:', error);
    return migrationRequired();
  }
}

const ALLOWED_TEAM_ROLES = new Set([
  'Founder • Superadmin',
  'Operations Lead',
  'Support Engineer',
  'Billing & Finance',
  'Read-Only Auditor',
]);

async function handleInviteTeamMember(
  request: Request,
  env: Env,
  actorEmail: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = typeof body?.role === 'string' ? body.role.trim() : 'Support Engineer';
  if (!name || !EMAIL_REGEX.test(email)) {
    return Response.json({ error: 'Valid name and email are required' }, { status: 400 });
  }
  if (!ALLOWED_TEAM_ROLES.has(role)) {
    return Response.json({ error: 'Invalid platform team role' }, { status: 400 });
  }
  const existing = await env.DB.prepare('SELECT id FROM platform_team_members WHERE email = ?').bind(email).first<any>();
  if (existing) {
    return Response.json({ error: 'A team member with this email already exists' }, { status: 409 });
  }
  const id = `usr_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO platform_team_members (id, name, email, role, status, mfa_enabled, last_active_at, created_at)
      VALUES (?, ?, ?, ?, 'invited', 0, NULL, ?)
    `).bind(id, name, email, role, now),
    env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'team.member_invited', NULL, ?, NULL, ?, ?)
    `).bind(auditId, actorEmail, `Invited ${email} as ${role}`, JSON.stringify({ id, name, email, role }), now),
  ]);
  return Response.json({
    ok: true,
    member: { id, name, email, role, status: 'invited', mfa_enabled: 0, last_active_at: null, created_at: now },
  }, { status: 201 });
}

async function handleUpdateTeamMemberRole(
  request: Request,
  env: Env,
  actorEmail: string,
  memberId: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const role = typeof body?.role === 'string' ? body.role.trim() : '';
  if (!role || !ALLOWED_TEAM_ROLES.has(role)) {
    return Response.json({ error: 'A valid platform team role is required' }, { status: 400 });
  }
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('UPDATE platform_team_members SET role = ? WHERE id = ?').bind(role, memberId),
    env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'team.role_changed', NULL, ?, NULL, ?, ?)
    `).bind(auditId, actorEmail, `Updated member ${memberId} role to ${role}`, JSON.stringify({ member_id: memberId, role }), now),
  ]);
  return Response.json({ ok: true, id: memberId, role, audit_id: auditId });
}

async function handleListQuotes(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(`
      SELECT id, target_name, lead_id, organization_id, billing_cycle, outlets,
             discount_pct, modules_json, monthly_total_minor, yearly_total_minor,
             status, created_by, created_at
      FROM platform_quotes
      ORDER BY created_at DESC
      LIMIT 50
    `).all<any>();
    return Response.json({ quotes: rows.results || [], data_source: 'cloudflare_d1' });
  } catch (error) {
    console.error('[PlatformAdmin] Quotes query failed:', error);
    return migrationRequired();
  }
}

async function handleCreateQuote(
  request: Request,
  env: Env,
  actorEmail: string,
): Promise<Response> {
  const body = await parseAdminJson(request);
  const targetName = typeof body?.target_name === 'string' ? body.target_name.trim() : '';
  const billingCycle = body?.billing_cycle === 'monthly' ? 'monthly' : 'yearly';
  const outlets = Math.min(200, Math.max(1, Math.round(Number(body?.outlets || 1))));
  const discountPct = Math.min(50, Math.max(0, Math.round(Number(body?.discount_pct || 0))));
  const rawModules = Array.isArray(body?.modules) ? body.modules : [];
  const validModuleKeys = new Set(FEATURE_CATALOG.map((f) => f.key));
  const modules: string[] = Array.from(
    new Set(
      rawModules.filter(
        (m: unknown): m is string => typeof m === 'string' && validModuleKeys.has(m as any),
      ),
    ),
  );

  // Authoritative server-side pricing from saas_feature_catalog / FEATURE_CATALOG
  const priceMap = new Map<string, number>(FEATURE_CATALOG.map((f) => [f.key, f.monthlyPriceMinor]));
  try {
    const catalogRows = await env.DB.prepare('SELECT key, monthly_price_minor FROM saas_feature_catalog').all<any>();
    for (const row of catalogRows.results || []) {
      priceMap.set(row.key, Number(row.monthly_price_minor));
    }
  } catch { /* fallback to FEATURE_CATALOG */ }

  const perOutletMinor = BASE_POS_MONTHLY_MINOR + modules.reduce((sum: number, key: string) => sum + (priceMap.get(key) ?? 0), 0);
  const grossMonthlyMinor = perOutletMinor * outlets;
  const monthlyTotalMinor = Math.round(grossMonthlyMinor * (1 - discountPct / 100));
  const yearlyTotalMinor = monthlyTotalMinor * ANNUAL_BILLING_MONTHS;

  if (!targetName) {
    return Response.json({ error: 'target_name is required' }, { status: 400 });
  }
  const id = `qt_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO platform_quotes
        (id, target_name, lead_id, organization_id, billing_cycle, outlets, discount_pct, modules_json, monthly_total_minor, yearly_total_minor, status, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?)
    `).bind(
      id,
      targetName,
      typeof body?.lead_id === 'string' ? body.lead_id : null,
      typeof body?.organization_id === 'string' ? body.organization_id : null,
      billingCycle,
      outlets,
      discountPct,
      JSON.stringify(modules),
      monthlyTotalMinor,
      yearlyTotalMinor,
      actorEmail,
      now,
    ),
    env.DB.prepare(`
      INSERT INTO platform_admin_audit_log
        (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
      VALUES (?, ?, 'quote.generated', ?, ?, NULL, ?, ?)
    `).bind(
      auditId,
      actorEmail,
      typeof body?.organization_id === 'string' ? body.organization_id : null,
      `Generated ${billingCycle} quote for ${targetName} (${outlets} outlets, ${discountPct}% discount)`,
      JSON.stringify({ id, target_name: targetName, billing_cycle: billingCycle, outlets, discount_pct: discountPct }),
      now,
    ),
  ]);
  return Response.json({ ok: true, id, audit_id: auditId }, { status: 201 });
}

async function handleListTerminals(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(`
      SELECT t.id, t.organization_id, o.name AS organization_name,
             t.branch_id, b.name AS branch_name,
             t.terminal_name, t.app_version, t.last_seen_at, t.created_at
      FROM terminals t
      JOIN organizations o ON o.id = t.organization_id
      LEFT JOIN branches b ON b.id = t.branch_id
      ORDER BY COALESCE(t.last_seen_at, '') DESC, t.created_at DESC
      LIMIT 200
    `).all<any>();
    return Response.json({ terminals: rows.results || [], data_source: 'cloudflare_d1' });
  } catch (error) {
    console.error('[PlatformAdmin] Terminals query failed:', error);
    return Response.json({ terminals: [], data_source: 'cloudflare_d1_empty' });
  }
}

async function handleTenantImpersonation(
  env: Env,
  actorEmail: string,
  tenantId: string,
): Promise<Response> {
  const tenant = await env.DB.prepare('SELECT id, name FROM organizations WHERE id = ?')
    .bind(tenantId)
    .first<any>();
  if (!tenant) return Response.json({ error: 'Tenant not found' }, { status: 404 });
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await env.DB.prepare(`
    INSERT INTO platform_admin_audit_log
      (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
    VALUES (?, ?, 'tenant.impersonation_started', ?, ?, NULL, ?, ?)
  `).bind(
    auditId,
    actorEmail,
    tenantId,
    `Audited read-only support impersonation started for ${tenant.name}`,
    JSON.stringify({ organization_id: tenantId, scope: 'read_only_diagnostics' }),
    now,
  ).run();
  return Response.json({
    ok: true,
    audit_id: auditId,
    tenant_id: tenantId,
    tenant_name: tenant.name,
    portal_url: `https://orderitup-app.pages.dev/auth/login/?support_org=${encodeURIComponent(tenantId)}`,
  });
}

// ── Super Admin HQ AI Control Centre (HQ01-HQ15, HQ23-HQ24) ───────────────

async function handleListAiProviders(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(
      `SELECT id, name, base_url, is_enabled, priority, status, updated_at FROM ai_providers ORDER BY priority ASC, name ASC`
    ).all();
    return Response.json({ ok: true, providers: rows.results || [] });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI providers table unavailable' }, { status: 500 });
  }
}

async function handleUpsertAiProvider(request: Request, env: Env, actorEmail: string): Promise<Response> {
  const body = await request.json().catch(() => null) as any;
  const id = typeof body?.id === 'string' ? body.id.trim().toLowerCase() : '';
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const baseUrl = typeof body?.base_url === 'string' ? body.base_url.trim() : '';
  if (!id || !name || !baseUrl) {
    return Response.json({ error: 'id, name, and base_url are required' }, { status: 400 });
  }
  const isEnabled = body.is_enabled === undefined ? 1 : body.is_enabled ? 1 : 0;
  const priority = Number.isFinite(Number(body.priority)) ? Number(body.priority) : 100;
  const status = ['healthy', 'degraded', 'down'].includes(body.status) ? body.status : 'healthy';
  const nowIso = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO ai_providers (id, name, base_url, is_enabled, priority, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      base_url = excluded.base_url,
      is_enabled = excluded.is_enabled,
      priority = excluded.priority,
      status = excluded.status,
      updated_at = excluded.updated_at
  `).bind(id, name, baseUrl, isEnabled, priority, status, nowIso, nowIso).run();

  await env.DB.prepare(`
    INSERT INTO platform_admin_audit_log (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
    VALUES (?, ?, 'platform_admin.ai_provider_upserted', NULL, ?, NULL, ?, ?)
  `).bind(crypto.randomUUID(), actorEmail, `Upserted AI provider ${id}`, JSON.stringify({ id, isEnabled, priority, status }), nowIso).run().catch(() => {});

  return Response.json({ ok: true, id, name, is_enabled: Boolean(isEnabled), priority, status });
}

async function handleListAiModels(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(
      `SELECT id, provider_id, model_id, display_name, role_tier, fallback_model_id, input_cost_per_1m_usd, output_cost_per_1m_usd, is_enabled, version_tag, updated_at
       FROM ai_model_configs ORDER BY provider_id ASC, display_name ASC`
    ).all();
    return Response.json({ ok: true, models: rows.results || [] });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI models table unavailable' }, { status: 500 });
  }
}

async function handleUpsertAiModel(request: Request, env: Env, actorEmail: string): Promise<Response> {
  const body = await request.json().catch(() => null) as any;
  const providerId = typeof body?.provider_id === 'string' ? body.provider_id.trim().toLowerCase() : '';
  const modelId = typeof body?.model_id === 'string' ? body.model_id.trim() : '';
  const displayName = typeof body?.display_name === 'string' ? body.display_name.trim() : modelId;
  if (!providerId || !modelId) {
    return Response.json({ error: 'provider_id and model_id are required' }, { status: 400 });
  }
  const id = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : `${providerId}:${modelId}`;
  const roleTier = ['general', 'reasoning', 'fast', 'voice', 'vision'].includes(body.role_tier) ? body.role_tier : 'general';
  const fallbackModelId = typeof body?.fallback_model_id === 'string' && body.fallback_model_id.trim() ? body.fallback_model_id.trim() : null;
  const isEnabled = body.is_enabled === undefined ? 1 : body.is_enabled ? 1 : 0;
  const versionTag = typeof body?.version_tag === 'string' && body.version_tag.trim() ? body.version_tag.trim() : 'v1';
  const nowIso = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO ai_model_configs (id, provider_id, model_id, display_name, role_tier, fallback_model_id, is_enabled, version_tag, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider_id, model_id) DO UPDATE SET
      display_name = excluded.display_name,
      role_tier = excluded.role_tier,
      fallback_model_id = excluded.fallback_model_id,
      is_enabled = excluded.is_enabled,
      version_tag = excluded.version_tag,
      updated_at = excluded.updated_at
  `).bind(id, providerId, modelId, displayName, roleTier, fallbackModelId, isEnabled, versionTag, nowIso, nowIso).run();

  await env.DB.prepare(`
    INSERT INTO platform_admin_audit_log (id, actor_email, action, organization_id, reason, before_json, after_json, created_at)
    VALUES (?, ?, 'platform_admin.ai_model_upserted', NULL, ?, NULL, ?, ?)
  `).bind(crypto.randomUUID(), actorEmail, `Upserted AI model ${modelId}`, JSON.stringify({ providerId, modelId, roleTier, fallbackModelId, isEnabled }), nowIso).run().catch(() => {});

  return Response.json({ ok: true, id, provider_id: providerId, model_id: modelId, is_enabled: Boolean(isEnabled) });
}

async function handleAiUsageSummary(url: URL, env: Env): Promise<Response> {
  const days = Math.min(Math.max(Number(url.searchParams.get('days') || 30), 1), 90);
  const cutoff = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  try {
    const byOrg = await env.DB.prepare(`
      SELECT organization_id,
             SUM(requests_count) AS requests_count,
             SUM(tokens_in) AS tokens_in,
             SUM(tokens_out) AS tokens_out,
             SUM(cost_usd_micros) AS cost_usd_micros
      FROM ai_usage_daily
      WHERE usage_date >= ?
      GROUP BY organization_id
      ORDER BY cost_usd_micros DESC, requests_count DESC
      LIMIT 100
    `).bind(cutoff).all();
    return Response.json({ ok: true, days, since: cutoff, organizations: byOrg.results || [] });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI usage table unavailable' }, { status: 500 });
  }
}

async function handleAiServiceHealth(env: Env): Promise<Response> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  try {
    const summary = await env.DB.prepare(`
      SELECT status,
             COUNT(*) AS count,
             ROUND(AVG(latency_ms), 1) AS avg_latency_ms
      FROM ai_request_telemetry
      WHERE created_at >= ?
      GROUP BY status
    `).bind(since).all();
    const providers = await env.DB.prepare(
      `SELECT id, name, status, is_enabled, priority FROM ai_providers ORDER BY priority ASC`
    ).all();
    return Response.json({
      ok: true,
      window: '24h',
      telemetry: summary.results || [],
      providers: providers.results || [],
    });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI telemetry unavailable' }, { status: 500 });
  }
}

async function handleAiPlatformBenchmarks(env: Env): Promise<Response> {
  try {
    const agg = await env.DB.prepare(`
      SELECT
        COUNT(DISTINCT organization_id) AS active_orgs,
        COUNT(*) AS total_orders,
        COALESCE(AVG(grand_total), 0) AS platform_avg_order_value
      FROM synced_orders
      WHERE status != 'cancelled' AND ordered_at >= datetime('now', '-30 days')
    `).first<{ active_orgs: number; total_orders: number; platform_avg_order_value: number }>();
    return Response.json({
      ok: true,
      window: '30d',
      anonymized: true,
      active_organizations: Number(agg?.active_orgs || 0),
      total_orders: Number(agg?.total_orders || 0),
      platform_avg_order_value: Number(Number(agg?.platform_avg_order_value || 0).toFixed(2)),
    });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'Benchmarks unavailable' }, { status: 500 });
  }
}

async function handleListAiPrompts(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(
      `SELECT id, feature_key, version_tag, system_instruction, safety_policy, is_active, updated_by, updated_at
       FROM ai_prompt_templates ORDER BY feature_key ASC, updated_at DESC`
    ).all();
    return Response.json({ ok: true, prompts: rows.results || [] });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI prompts table unavailable' }, { status: 500 });
  }
}

async function handleUpsertAiPrompt(request: Request, env: Env, actorEmail: string): Promise<Response> {
  const body = await request.json().catch(() => null) as any;
  const featureKey = typeof body?.feature_key === 'string' ? body.feature_key.trim() : '';
  const systemInstruction = typeof body?.system_instruction === 'string' ? body.system_instruction.trim() : '';
  if (!featureKey || !systemInstruction) {
    return Response.json({ error: 'feature_key and system_instruction are required' }, { status: 400 });
  }
  const versionTag = typeof body?.version_tag === 'string' && body.version_tag.trim() ? body.version_tag.trim() : 'v1';
  const safetyPolicy = typeof body?.safety_policy === 'string' && body.safety_policy.trim() ? body.safety_policy.trim() : 'strict_no_pii';
  const isActive = body.is_active === undefined ? 1 : body.is_active ? 1 : 0;
  const id = `${featureKey}:${versionTag}`;
  const nowIso = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO ai_prompt_templates (id, feature_key, version_tag, system_instruction, safety_policy, is_active, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(feature_key, version_tag) DO UPDATE SET
      system_instruction = excluded.system_instruction,
      safety_policy = excluded.safety_policy,
      is_active = excluded.is_active,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).bind(id, featureKey, versionTag, systemInstruction, safetyPolicy, isActive, actorEmail, nowIso).run();

  return Response.json({ ok: true, id, feature_key: featureKey, version_tag: versionTag });
}

async function handleListAiBudgets(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(
      `SELECT organization_id, monthly_token_limit, monthly_budget_usd_micros, hard_cap_enabled, updated_by, updated_at
       FROM ai_tenant_budgets ORDER BY updated_at DESC LIMIT 100`
    ).all();
    return Response.json({ ok: true, budgets: rows.results || [] });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI budgets table unavailable' }, { status: 500 });
  }
}

async function handleUpsertAiBudget(request: Request, env: Env, actorEmail: string): Promise<Response> {
  const body = await request.json().catch(() => null) as any;
  const orgId = typeof body?.organization_id === 'string' ? body.organization_id.trim() : '';
  if (!orgId) return Response.json({ error: 'organization_id is required' }, { status: 400 });
  const tokenLimit = Math.max(1000, Math.round(Number(body.monthly_token_limit || 1000000)));
  const budgetMicros = Math.max(0, Math.round(Number(body.monthly_budget_usd_micros || 10000000)));
  const hardCap = body.hard_cap_enabled ? 1 : 0;
  const nowIso = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO ai_tenant_budgets (organization_id, monthly_token_limit, monthly_budget_usd_micros, hard_cap_enabled, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(organization_id) DO UPDATE SET
      monthly_token_limit = excluded.monthly_token_limit,
      monthly_budget_usd_micros = excluded.monthly_budget_usd_micros,
      hard_cap_enabled = excluded.hard_cap_enabled,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).bind(orgId, tokenLimit, budgetMicros, hardCap, actorEmail, nowIso).run();

  return Response.json({ ok: true, organization_id: orgId, monthly_token_limit: tokenLimit, hard_cap_enabled: Boolean(hardCap) });
}

async function handleListAiAnnouncements(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(
      `SELECT id, title, message, severity, is_active, created_by, created_at
       FROM ai_announcements ORDER BY created_at DESC LIMIT 20`
    ).all();
    return Response.json({ ok: true, announcements: rows.results || [] });
  } catch (err: any) {
    return Response.json({ ok: false, error: err?.message || 'AI announcements table unavailable' }, { status: 500 });
  }
}

async function handleCreateAiAnnouncement(request: Request, env: Env, actorEmail: string): Promise<Response> {
  const body = await request.json().catch(() => null) as any;
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!title || !message) return Response.json({ error: 'title and message are required' }, { status: 400 });
  const severity = ['info', 'warning', 'critical'].includes(body.severity) ? body.severity : 'info';
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO ai_announcements (id, title, message, severity, is_active, created_by, created_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `).bind(id, title, message, severity, actorEmail, nowIso).run();

  return Response.json({ ok: true, id, title, severity });
}

/**
 * Dispatch all /api/platform-admin/* paths. Returns 401 rather than falling through
 * to normal restaurant-owner authentication when a platform token is missing/invalid.
 */
export async function handlePlatformAdminRequest(
  request: Request,
  env: Env,
  path: string,
  method: string,
): Promise<Response> {
  if (path === '/api/platform-admin/login' && method === 'POST') {
    return handlePlatformAdminLogin(request, env);
  }

  const admin = await verifyPlatformAdmin(request, env);
  if (!admin) {
    const config = configuredAdmin(env);
    if (!config) return Response.json({ error: 'Platform admin is not configured', code: 'PLATFORM_ADMIN_NOT_CONFIGURED' }, { status: 503 });
    return Response.json({ error: 'Unauthorized: valid platform administrator token required' }, { status: 401 });
  }

  if (path === '/api/platform-admin/me' && method === 'GET') {
    return Response.json({ admin: { email: admin.email, role: 'platform_admin' } });
  }
  if (path === '/api/platform-admin/overview' && method === 'GET') {
    return handleOverview(env);
  }
  if (path === '/api/platform-admin/plans' && method === 'GET') {
    return handleListPlans(env);
  }
  if (path === '/api/platform-admin/feature-catalog' && method === 'GET') {
    return handleListFeatureCatalog(env);
  }
  const featureCatalogMatch = path.match(/^\/api\/platform-admin\/feature-catalog\/([^/]+)$/);
  if (featureCatalogMatch && method === 'PATCH') {
    return handleUpdateFeatureCatalogItem(request, env, admin.email, decodeURIComponent(featureCatalogMatch[1]));
  }
  if (path === '/api/platform-admin/incidents' && method === 'GET') {
    return handleListIncidents(env);
  }
  const incidentPatchMatch = path.match(/^\/api\/platform-admin\/incidents\/([^/]+)$/);
  if (incidentPatchMatch && method === 'PATCH') {
    return handleUpdateIncidentStatus(request, env, admin.email, decodeURIComponent(incidentPatchMatch[1]));
  }
  if (path === '/api/platform-admin/invoices' && method === 'GET') {
    return handleListInvoices(env);
  }
  if (path === '/api/platform-admin/team' && method === 'GET') {
    return handleListTeamMembers(env);
  }
  if (path === '/api/platform-admin/team' && method === 'POST') {
    return handleInviteTeamMember(request, env, admin.email);
  }
  const teamRoleMatch = path.match(/^\/api\/platform-admin\/team\/([^/]+)\/role$/);
  if (teamRoleMatch && method === 'PATCH') {
    return handleUpdateTeamMemberRole(request, env, admin.email, decodeURIComponent(teamRoleMatch[1]));
  }
  if (path === '/api/platform-admin/quotes' && method === 'GET') {
    return handleListQuotes(env);
  }
  if (path === '/api/platform-admin/quotes' && method === 'POST') {
    return handleCreateQuote(request, env, admin.email);
  }
  const impersonateMatch = path.match(/^\/api\/platform-admin\/tenants\/([^/]+)\/impersonate$/);
  if (impersonateMatch && method === 'POST') {
    return handleTenantImpersonation(env, admin.email, decodeURIComponent(impersonateMatch[1]));
  }
  if (path === '/api/platform-admin/tenants' && method === 'GET') {
    return handleListTenants(new URL(request.url), env);
  }
  if (path === '/api/platform-admin/terminals' && method === 'GET') {
    return handleListTerminals(env);
  }
  if (path === '/api/platform-admin/pilot-requests' || path.startsWith('/api/platform-admin/pilot-requests/')) {
    return handleAdminPilotRequests(request, env, path, method, admin.email);
  }
  if (path === '/api/platform-admin/billing/webhook-events' && method === 'GET') {
    return handleListSaasPaymentWebhookEvents(new URL(request.url), env);
  }
  if (path === '/api/platform-admin/audit-logs' && method === 'GET') {
    return handleListPlatformAuditLogs(new URL(request.url), env);
  }
  if (path === '/api/platform-admin/ai/providers' && method === 'GET') {
    return handleListAiProviders(env);
  }
  if (path === '/api/platform-admin/ai/providers' && method === 'POST') {
    return handleUpsertAiProvider(request, env, admin.email);
  }
  if (path === '/api/platform-admin/ai/models' && method === 'GET') {
    return handleListAiModels(env);
  }
  if (path === '/api/platform-admin/ai/models' && method === 'POST') {
    return handleUpsertAiModel(request, env, admin.email);
  }
  if (path === '/api/platform-admin/ai/usage' && method === 'GET') {
    return handleAiUsageSummary(new URL(request.url), env);
  }
  if (path === '/api/platform-admin/ai/health' && method === 'GET') {
    return handleAiServiceHealth(env);
  }
  if (path === '/api/platform-admin/ai/benchmarks' && method === 'GET') {
    return handleAiPlatformBenchmarks(env);
  }
  if (path === '/api/platform-admin/ai/prompts' && method === 'GET') {
    return handleListAiPrompts(env);
  }
  if (path === '/api/platform-admin/ai/prompts' && method === 'POST') {
    return handleUpsertAiPrompt(request, env, admin.email);
  }
  if (path === '/api/platform-admin/ai/budgets' && method === 'GET') {
    return handleListAiBudgets(env);
  }
  if (path === '/api/platform-admin/ai/budgets' && method === 'POST') {
    return handleUpsertAiBudget(request, env, admin.email);
  }
  if (path === '/api/platform-admin/ai/announcements' && method === 'GET') {
    return handleListAiAnnouncements(env);
  }
  if (path === '/api/platform-admin/ai/announcements' && method === 'POST') {
    return handleCreateAiAnnouncement(request, env, admin.email);
  }
  const webhookRetryMatch = path.match(/^\/api\/platform-admin\/billing\/webhook-events\/([^/]+)\/retry$/);
  if (webhookRetryMatch && method === 'POST') {
    let eventId: string;
    try { eventId = decodeURIComponent(webhookRetryMatch[1]); }
    catch { return Response.json({ error: 'Invalid webhook event ID' }, { status: 400 }); }
    return handleRetrySaasPaymentWebhook(request, env, admin.email, eventId);
  }
  const accountStatusMatch = path.match(/^\/api\/platform-admin\/tenants\/([^/]+)\/account-status$/);
  if (accountStatusMatch && method === 'PATCH') {
    return handleUpdateTenantAccountStatus(request, env, admin.email, decodeURIComponent(accountStatusMatch[1]));
  }
  const subscriptionMatch = path.match(/^\/api\/platform-admin\/tenants\/([^/]+)\/subscription$/);
  if (subscriptionMatch && method === 'PATCH') {
    return handleUpdateTenantSubscription(request, env, admin.email, decodeURIComponent(subscriptionMatch[1]));
  }
  if (path.startsWith('/api/platform-admin/tenants/') && method === 'GET') {
    const tenantId = decodeURIComponent(path.slice('/api/platform-admin/tenants/'.length));
    return handleTenantDetail(tenantId, env);
  }

  return Response.json({ error: 'Platform admin endpoint not found' }, { status: 404 });
}
