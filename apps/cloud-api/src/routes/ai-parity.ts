/**
 * Cloud AI Parity & Budget Enforcement (/api/ai/*)
 */

import { Env } from './pairing';
import { UserMembership, isOrgOwnerOrAdmin } from '../rbac';
import { checkRateLimit, createRateLimitResponse } from '../rate-limit';

function isOwnerOrManager(memberships: UserMembership[]): boolean {
  return isOrgOwnerOrAdmin(memberships) || memberships.some(
    (m) => m.status === 'active' && ['owner', 'admin', 'manager', 'branch_manager'].includes(m.role)
  );
}

function isOwnerManagerCashier(memberships: UserMembership[]): boolean {
  return isOwnerOrManager(memberships) || memberships.some(
    (m) => m.status === 'active' && m.role === 'cashier'
  );
}

async function readJson(request: Request): Promise<Record<string, any>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const ENC_PREFIX = 'enc:v1:';
const AI_CREDENTIAL_INFO = new TextEncoder().encode('orderitup-ai-credentials-v1');
const AI_CREDENTIAL_SALT = new TextEncoder().encode('orderitup-d1-ai-config-salt');

export class AiEncryptionKeyMissingError extends Error {
  readonly code = 'AI_ENCRYPTION_KEY_MISSING';
  constructor() {
    super('Server-side AI credential encryption key is not configured.');
  }
}

function getAiEncryptionSecret(env: Env): string | null {
  const raw = env.AI_CREDENTIALS_ENCRYPTION_KEY || env.ENCRYPTION_KEY || '';
  return raw.trim() ? raw.trim() : null;
}

async function deriveAesGcmKey(secret: string, usages: ('encrypt' | 'decrypt')[]): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: AI_CREDENTIAL_SALT, info: AI_CREDENTIAL_INFO },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length > 8) return `${key.slice(0, 4)}...${key.slice(-4)}`;
  return '••••••••';
}

async function encryptAiSecret(env: Env, plaintext: string): Promise<string> {
  if (!plaintext) return '';
  const secret = getAiEncryptionSecret(env);
  if (!secret) throw new AiEncryptionKeyMissingError();
  const key = await deriveAesGcmKey(secret, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${ENC_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
}

async function decryptAiSecret(env: Env, stored: string): Promise<string> {
  if (!stored || !stored.startsWith(ENC_PREFIX)) return '';
  const secret = getAiEncryptionSecret(env);
  if (!secret) return '';
  const parts = stored.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 2) return '';
  try {
    const iv = fromBase64(parts[0]);
    const ciphertext = fromBase64(parts[1]);
    const key = await deriveAesGcmKey(secret, ['decrypt']);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '';
  }
}

async function getAiConfig(env: Env, orgId: string): Promise<{ enabled: boolean; model: string; apiKey: string; hasStoredKey: boolean }> {
  const row = await env.DB.prepare(
    `SELECT value FROM cloud_settings WHERE organization_id = ? AND branch_id = '' AND key = 'ai_config'`
  ).bind(orgId).first<{ value: string }>().catch(() => null);
  if (!row?.value) return { enabled: false, model: 'openrouter/free', apiKey: '', hasStoredKey: false };
  try {
    const parsed = JSON.parse(row.value);
    const model = typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : 'openrouter/free';
    const enabled = Boolean(parsed.enabled);
    if (typeof parsed.encryptedApiKey === 'string' && parsed.encryptedApiKey.startsWith(ENC_PREFIX)) {
      const apiKey = await decryptAiSecret(env, parsed.encryptedApiKey);
      return { enabled, model, apiKey, hasStoredKey: true };
    }
    const legacyKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
    return { enabled, model, apiKey: legacyKey, hasStoredKey: Boolean(legacyKey) };
  } catch {
    return { enabled: false, model: 'openrouter/free', apiKey: '', hasStoredKey: false };
  }
}

async function setAiConfig(env: Env, orgId: string, next: { enabled: boolean; model: string; apiKey: string }): Promise<void> {
  const now = new Date().toISOString();
  const encryptedApiKey = next.apiKey ? await encryptAiSecret(env, next.apiKey) : '';
  const payload = {
    enabled: next.enabled,
    model: next.model,
    ...(encryptedApiKey ? { encryptedApiKey } : {}),
  };
  await env.DB.prepare(`
    INSERT INTO cloud_settings (organization_id, branch_id, key, value, updated_at)
    VALUES (?, '', 'ai_config', ?, ?)
    ON CONFLICT(organization_id, branch_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).bind(orgId, JSON.stringify(payload), now).run();
}

export interface BudgetCheckResult {
  allowed: boolean;
  budgetConfigured?: boolean;
  status?: number;
  error?: string;
  code?: string;
  tokensUsed?: number;
  tokenLimit?: number;
  costMicros?: number;
  budgetMicros?: number;
}

export async function enforceCloudAiBudget(env: Env, orgId: string): Promise<BudgetCheckResult> {
  try {
    const provider = await env.DB.prepare(
      `SELECT is_enabled, status FROM ai_providers WHERE id = 'openrouter'`
    ).first<{ is_enabled: number; status: string }>();
    if (provider && (Number(provider.is_enabled) === 0 || provider.status === 'down')) {
      return {
        allowed: false,
        status: 503,
        code: 'AI_PROVIDER_DISABLED',
        error: 'OpenRouter provider is currently disabled by platform administration.',
      };
    }

    const budget = await env.DB.prepare(
      `SELECT monthly_token_limit, monthly_budget_usd_micros, hard_cap_enabled FROM ai_tenant_budgets WHERE organization_id = ?`
    ).bind(orgId).first<{ monthly_token_limit: number; monthly_budget_usd_micros: number; hard_cap_enabled: number }>();

    const monthStart = `${new Date().toISOString().slice(0, 7)}-01`;
    const usage = await env.DB.prepare(
      `SELECT COALESCE(SUM(tokens_in + tokens_out), 0) AS total_tokens, COALESCE(SUM(cost_usd_micros), 0) AS total_cost
       FROM ai_usage_daily WHERE organization_id = ? AND usage_date >= ?`
    ).bind(orgId, monthStart).first<{ total_tokens: number; total_cost: number }>();

    const tokensUsed = Number(usage?.total_tokens || 0);
    const costMicros = Number(usage?.total_cost || 0);

    if (!budget || Number(budget.hard_cap_enabled) !== 1) {
      return { allowed: true, budgetConfigured: false, tokensUsed, costMicros };
    }

    const tokenLimit = Number(budget.monthly_token_limit || 0);
    const budgetMicros = Number(budget.monthly_budget_usd_micros || 0);
    if ((tokenLimit > 0 && tokensUsed >= tokenLimit) || (budgetMicros > 0 && costMicros >= budgetMicros)) {
      return {
        allowed: false,
        budgetConfigured: true,
        status: 429,
        code: 'AI_BUDGET_EXCEEDED',
        error: 'Monthly AI token or monetary budget limit exceeded for this organization.',
        tokensUsed,
        tokenLimit,
        costMicros,
        budgetMicros,
      };
    }

    return { allowed: true, budgetConfigured: true, tokensUsed, tokenLimit, costMicros, budgetMicros };
  } catch {
    // Fail closed: never allow unlimited AI usage when budget/provider limits cannot be verified
    return {
      allowed: false,
      status: 503,
      code: 'AI_BUDGET_UNAVAILABLE',
      error: 'Unable to verify AI spending limits because the budget service is unavailable.',
    };
  }
}

export async function enforceCloudAiAccess(env: Env, orgId: string): Promise<Response | null> {
  const rate = await checkRateLimit(env.DB, {
    keyPrefix: 'ai_org_minute',
    identifier: orgId,
    limit: 30,
    windowSeconds: 60,
  });
  if (!rate.allowed) {
    return createRateLimitResponse(rate);
  }
  const budgetCheck = await enforceCloudAiBudget(env, orgId);
  if (!budgetCheck.allowed) {
    return Response.json(
      { ok: false, error: budgetCheck.error, code: budgetCheck.code },
      { status: budgetCheck.status || 429 },
    );
  }
  return null;
}

export async function recordCloudAiUsage(
  env: Env,
  params: {
    orgId: string;
    featureKey: string;
    modelId: string;
    tokensIn: number;
    tokensOut: number;
    latencyMs: number;
    status: 'ok' | 'fallback' | 'error';
    errorCode?: string | null;
  }
): Promise<void> {
  const usageDate = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  try {
    const modelCfg = await env.DB.prepare(
      `SELECT input_cost_per_1m_usd, output_cost_per_1m_usd FROM ai_model_configs WHERE model_id = ? LIMIT 1`
    ).bind(params.modelId).first<{ input_cost_per_1m_usd: number; output_cost_per_1m_usd: number }>();

    const inCost = ((params.tokensIn || 0) / 1_000_000) * Number(modelCfg?.input_cost_per_1m_usd || 0);
    const outCost = ((params.tokensOut || 0) / 1_000_000) * Number(modelCfg?.output_cost_per_1m_usd || 0);
    const costMicros = Math.round((inCost + outCost) * 1_000_000);

    await env.DB.prepare(`
      INSERT INTO ai_usage_daily (id, usage_date, organization_id, feature_key, model_id, requests_count, tokens_in, tokens_out, cost_usd_micros, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(usage_date, organization_id, feature_key, model_id) DO UPDATE SET
        requests_count = ai_usage_daily.requests_count + 1,
        tokens_in = ai_usage_daily.tokens_in + excluded.tokens_in,
        tokens_out = ai_usage_daily.tokens_out + excluded.tokens_out,
        cost_usd_micros = ai_usage_daily.cost_usd_micros + excluded.cost_usd_micros,
        updated_at = excluded.updated_at
    `).bind(
      `${usageDate}:${params.orgId}:${params.featureKey}:${params.modelId}`,
      usageDate,
      params.orgId,
      params.featureKey,
      params.modelId,
      params.tokensIn,
      params.tokensOut,
      costMicros,
      now,
    ).run();

    await env.DB.prepare(`
      INSERT INTO ai_request_telemetry (id, organization_id, feature_key, provider_id, model_id, latency_ms, tokens_in, tokens_out, status, error_code, created_at)
      VALUES (?, ?, ?, 'openrouter', ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      params.orgId,
      params.featureKey,
      params.modelId,
      params.latencyMs,
      params.tokensIn,
      params.tokensOut,
      params.status,
      params.errorCode || null,
      now,
    ).run();
  } catch {
    // Non-fatal if telemetry tables are absent
  }
}

export async function handleCloudAiRequest(
  request: Request,
  env: Env,
  path: string,
  method: string,
  claims: any,
  memberships: UserMembership[],
): Promise<Response | null> {
  if (!path.startsWith('/api/ai/') && path !== '/api/ai') return null;

  const orgId = claims.org;
  const userId = claims.sub;

  if (path === '/api/ai/config') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const stored = await getAiConfig(env, orgId);
    if (method === 'GET') {
      return Response.json({
        ok: true,
        enabled: stored.enabled,
        model: stored.model,
        hasApiKey: stored.hasStoredKey || Boolean(stored.apiKey),
        api_key_masked: maskApiKey(stored.apiKey),
      });
    }
    if (method === 'POST' || method === 'PUT') {
      const body = await readJson(request);
      const rawModel = typeof body.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 128) : stored.model;
      const incomingKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';
      const clearKey = body.clear_api_key === true;
      const nextApiKey = clearKey ? '' : (incomingKey || stored.apiKey);
      const next = {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
        model: rawModel,
        apiKey: nextApiKey,
      };
      try {
        await setAiConfig(env, orgId, next);
      } catch (err: any) {
        if (err instanceof AiEncryptionKeyMissingError) {
          return Response.json({ ok: false, error: err.message, code: err.code }, { status: 503 });
        }
        return Response.json({ ok: false, error: 'Failed to save AI configuration.' }, { status: 500 });
      }
      return Response.json({
        ok: true,
        enabled: next.enabled,
        model: next.model,
        hasApiKey: Boolean(next.apiKey),
        api_key_masked: maskApiKey(next.apiKey),
      });
    }
  }

  if (path === '/api/ai/test-connection' && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const body = await readJson(request);
    const stored = await getAiConfig(env, orgId);
    const apiKey = (typeof body.api_key === 'string' && body.api_key.trim()) || stored.apiKey;
    const model = (typeof body.model === 'string' && body.model.trim()) || stored.model;
    if (!apiKey) return Response.json({ ok: false, message: 'Please enter an OpenRouter API key first.' });

    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with OK' }], max_tokens: 5 }),
      });
      if (!resp.ok) return Response.json({ ok: false, message: `OpenRouter returned HTTP ${resp.status}` });
      return Response.json({ ok: true, message: `Connected to OpenRouter (${model})` });
    } catch {
      return Response.json({ ok: false, message: 'Failed to reach OpenRouter' });
    }
  }

  if (path === '/api/ai/briefing' && method === 'GET') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-7 days')`
    ).bind(orgId).first<{ orders_count: number; revenue: number }>();
    const lowStock = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM ingredients WHERE organization_id = ? AND current_stock <= min_stock`
    ).bind(orgId).first<{ count: number }>().catch(() => ({ count: 0 }));

    return Response.json({
      ok: true,
      generated_at: new Date().toISOString(),
      baseline_7d_avg_revenue: Number(((stats?.revenue || 0) / 7).toFixed(2)),
      anomalies: Number(lowStock?.count || 0) > 0
        ? [{ type: 'low_stock', severity: 'warning', message: `${lowStock?.count} ingredient(s) are at or below minimum stock.` }]
        : [],
    });
  }

  if (path === '/api/ai/insights' && method === 'GET') {
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-7 days')`
    ).bind(orgId).first<{ orders_count: number; revenue: number }>();
    const lowStock = await env.DB.prepare(
      `SELECT name, current_stock, min_stock, unit FROM ingredients WHERE organization_id = ? AND current_stock <= min_stock LIMIT 10`
    ).bind(orgId).all<any>().catch(() => ({ results: [] }));
    const topItems = await env.DB.prepare(
      `SELECT soi.product_name, SUM(soi.quantity) AS qty, SUM(soi.subtotal) AS rev
       FROM synced_order_items soi JOIN synced_orders so ON soi.order_id = so.id
       WHERE so.organization_id = ? AND so.status != 'cancelled' AND so.ordered_at >= datetime('now', '-30 days')
       GROUP BY soi.product_name ORDER BY qty DESC LIMIT 20`
    ).bind(orgId).all<any>().catch(() => ({ results: [] }));

    const lowList = lowStock.results || [];
    const insights = [
      {
        id: 'weekly-sales',
        title: '7-Day Sales Summary',
        summary: `${Number(stats?.orders_count || 0)} orders totaling ${Number(stats?.revenue || 0).toFixed(2)} in the last 7 days.`,
        type: 'revenue',
      },
    ];
    if (lowList.length > 0) {
      insights.push({
        id: 'low-stock',
        title: 'Low Stock Alert',
        summary: `${lowList.length} ingredients are at or below minimum stock levels.`,
        type: 'inventory',
      });
    }
    const avgDaily = Number(((stats?.revenue || 0) / 7).toFixed(2));
    return Response.json({
      ok: true,
      insights,
      prep_forecast: lowList.map((i: any) => ({
        item: i.name,
        current_stock: Number(i.current_stock || 0),
        minimum_stock: Number(i.min_stock || 0),
        unit: i.unit || 'kg',
      })),
      sales_forecast: Array.from({ length: 7 }, (_, idx) => {
        const d = new Date(Date.now() + (idx + 1) * 86_400_000).toISOString().slice(0, 10);
        return {
          forecast_date: d,
          predicted_value: avgDaily,
          confidence_low: Number((avgDaily * 0.85).toFixed(2)),
          confidence_high: Number((avgDaily * 1.15).toFixed(2)),
        };
      }),
      bcg_matrix: {
        stars: (topItems.results || []).slice(0, 5).map((r: any) => ({ product_name: r.product_name, quantity: Number(r.qty), revenue: Number(r.rev) })),
        plowhorses: [],
        puzzles: [],
        dogs: [],
      },
      generatedAt: new Date().toISOString(),
    });
  }

  if (path === '/api/ai/conversations' && method === 'GET') {
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const rows = await env.DB.prepare(
      `SELECT id, title, language, created_at, updated_at FROM ai_conversations WHERE organization_id = ? AND user_id = ? ORDER BY updated_at DESC LIMIT 20`
    ).bind(orgId, userId).all().catch(() => ({ results: [] }));
    return Response.json({ ok: true, conversations: rows.results || [] });
  }

  const convMatch = path.match(/^\/api\/ai\/conversations\/([^/]+)$/);
  if (convMatch && method === 'GET') {
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const convId = decodeURIComponent(convMatch[1]);
    const conv = await env.DB.prepare(
      `SELECT id, title, language FROM ai_conversations WHERE id = ? AND organization_id = ? AND user_id = ?`
    ).bind(convId, orgId, userId).first();
    if (!conv) return Response.json({ error: 'Conversation not found' }, { status: 404 });
    const messages = await env.DB.prepare(
      `SELECT id, sender, content, action_item, tool_used, powered_by, created_at FROM ai_messages WHERE conversation_id = ? AND organization_id = ? ORDER BY created_at ASC`
    ).bind(convId, orgId).all();
    return Response.json({ ok: true, conversation: conv, messages: messages.results || [] });
  }

  if (path === '/api/ai/ask' && method === 'POST') {
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const body = await readJson(request);
    const question = String(body.question || '').trim().slice(0, 1500);
    if (!question) return Response.json({ error: 'question is required' }, { status: 400 });

    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;

    const stored = await getAiConfig(env, orgId);
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-7 days')`
    ).bind(orgId).first<{ orders_count: number; revenue: number }>();
    const topItems = await env.DB.prepare(
      `SELECT soi.product_name, SUM(soi.quantity) AS qty, SUM(soi.subtotal) AS rev
       FROM synced_order_items soi JOIN synced_orders so ON soi.order_id = so.id
       WHERE so.organization_id = ? AND so.status != 'cancelled' AND so.ordered_at >= datetime('now', '-7 days')
       GROUP BY soi.product_name ORDER BY qty DESC LIMIT 5`
    ).bind(orgId).all<{ product_name: string; qty: number; rev: number }>().catch(() => ({ results: [] }));
    const topList = (topItems.results || []).map((i) => `${i.product_name} (${i.qty})`).join(', ');

    let answer = '';
    let poweredBy = 'local_analytics_engine';
    if (!stored.apiKey || !stored.enabled) {
      answer = `7-day summary: ${Number(stats?.orders_count || 0)} orders, revenue ${Number(stats?.revenue || 0).toFixed(2)}${topList ? `. Top items: ${topList}` : ''}. Configure your OpenRouter API key for conversational AI.`;
    } else {
      const startMs = Date.now();
      try {
        const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${stored.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: stored.model,
            messages: [
              {
                role: 'system',
                content: `You are Order It Up POS AI Copilot. 7-day context: ${Number(stats?.orders_count || 0)} orders, revenue ${Number(stats?.revenue || 0).toFixed(2)}${topList ? `, top items: ${topList}` : ''}. Answer concisely.`,
              },
              { role: 'user', content: question },
            ],
            max_tokens: 400,
          }),
        });
        const latencyMs = Date.now() - startMs;
        if (!resp.ok) {
          await recordCloudAiUsage(env, { orgId, featureKey: 'aiCopilot', modelId: stored.model, tokensIn: 0, tokensOut: 0, latencyMs, status: 'error', errorCode: `HTTP_${resp.status}` });
          answer = `OpenRouter returned ${resp.status}. 7-day summary: ${Number(stats?.orders_count || 0)} orders, revenue ${Number(stats?.revenue || 0).toFixed(2)}.`;
        } else {
          const data: any = await resp.json();
          answer = data?.choices?.[0]?.message?.content || 'No response from AI model.';
          poweredBy = 'openrouter';
          await recordCloudAiUsage(env, {
            orgId,
            featureKey: 'aiCopilot',
            modelId: stored.model,
            tokensIn: Number(data?.usage?.prompt_tokens || 0),
            tokensOut: Number(data?.usage?.completion_tokens || 0),
            latencyMs,
            status: 'ok',
          });
        }
      } catch {
        await recordCloudAiUsage(env, { orgId, featureKey: 'aiCopilot', modelId: stored.model, tokensIn: 0, tokensOut: 0, latencyMs: Date.now() - startMs, status: 'error', errorCode: 'NETWORK_ERROR' });
        answer = `7-day summary: ${Number(stats?.orders_count || 0)} orders, revenue ${Number(stats?.revenue || 0).toFixed(2)}.`;
      }
    }

    let conversationId = typeof body.conversation_id === 'string' && body.conversation_id.trim() ? body.conversation_id.trim() : null;
    if (body.persist !== false) {
      try {
        const now = new Date().toISOString();
        if (!conversationId) {
          conversationId = crypto.randomUUID();
          await env.DB.prepare(
            `INSERT INTO ai_conversations (id, organization_id, user_id, role, title, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(conversationId, orgId, userId, claims.role || 'owner', question.slice(0, 80), String(body.language || 'en'), now, now).run();
        }
        await env.DB.prepare(
          `INSERT INTO ai_messages (id, conversation_id, organization_id, sender, content, powered_by, created_at) VALUES (?, ?, ?, 'user', ?, NULL, ?)`
        ).bind(crypto.randomUUID(), conversationId, orgId, question, now).run();
        await env.DB.prepare(
          `INSERT INTO ai_messages (id, conversation_id, organization_id, sender, content, powered_by, created_at) VALUES (?, ?, ?, 'ai', ?, ?, ?)`
        ).bind(crypto.randomUUID(), conversationId, orgId, answer, poweredBy, now).run();
      } catch {
        // Ignore if conversation tables are not migrated yet
      }
    }

    return Response.json({
      ok: true,
      answer,
      powered_by: poweredBy,
      conversation_id: conversationId,
      configured: Boolean(stored.apiKey),
      copilot_tools_supported: false,
      tools_dispatched: [],
    });
  }

  if (path === '/api/ai/procurement-recommendations' && method === 'GET') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const rows = await env.DB.prepare(
      `SELECT id, name, unit, current_stock, min_stock, cost_per_unit FROM ingredients WHERE organization_id = ? AND current_stock <= min_stock ORDER BY (current_stock - min_stock) ASC LIMIT 30`
    ).bind(orgId).all<any>().catch(() => ({ results: [] }));
    const recommendations = (rows.results || []).map((r: any) => {
      const deficit = Math.max(0, Number(r.min_stock || 0) * 2 - Number(r.current_stock || 0));
      const unitCost = Number(r.cost_per_unit || 0);
      return {
        ingredient_id: r.id,
        ingredient_name: r.name,
        unit: r.unit || 'kg',
        current_stock: Number(r.current_stock || 0),
        minimum_stock: Number(r.min_stock || 0),
        recommended_order_qty: Number(deficit.toFixed(2)),
        estimated_unit_cost: unitCost,
        estimated_line_total: Number((deficit * unitCost).toFixed(2)),
        urgency: Number(r.current_stock || 0) <= Number(r.min_stock || 0) * 0.5 ? 'HIGH' : 'MEDIUM',
      };
    });
    return Response.json({ ok: true, recommendations });
  }

  if (path === '/api/ai/crm-insights' && method === 'GET') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const custRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM customers WHERE organization_id = ?`).bind(orgId).first<{ cnt: number }>();
    const total = Number(custRow?.cnt || 0);
    return Response.json({
      ok: true,
      total_customers: total,
      segments: [
        { segment: 'Champions', customer_count: 0, avg_spend: 0, avg_orders: 0, recommended_action: 'Reward with VIP early access.' },
        { segment: 'Loyal', customer_count: 0, avg_spend: 0, avg_orders: 0, recommended_action: 'Offer combo upgrades.' },
        { segment: 'At Risk', customer_count: 0, avg_spend: 0, avg_orders: 0, recommended_action: 'Send a 15% win-back offer.' },
        { segment: 'New', customer_count: total, avg_spend: 0, avg_orders: 0, recommended_action: 'Send a second-visit welcome discount.' },
      ],
    });
  }

  if (path === '/api/ai/kds-eta' && method === 'GET') {
    const active = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM synced_orders WHERE organization_id = ? AND status IN ('pending', 'preparing', 'active')`
    ).bind(orgId).first<{ cnt: number }>();
    const count = Number(active?.cnt || 0);
    return Response.json({
      ok: true,
      active_orders: count,
      active_items: count,
      estimated_wait_mins: Math.min(45, 8 + count * 3),
      load_level: count >= 10 ? 'HIGH' : count >= 4 ? 'MEDIUM' : 'LOW',
      stations: [],
    });
  }

  if (path === '/api/ai/staff-demand' && method === 'GET') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const orders = await env.DB.prepare(
      `SELECT ordered_at FROM synced_orders WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-14 days') LIMIT 5000`
    ).bind(orgId).all<{ ordered_at: string }>();
    const windows = [
      { label: '08:00–11:00 (Breakfast)', start: 8, end: 11, count: 0 },
      { label: '11:00–15:00 (Lunch)', start: 11, end: 15, count: 0 },
      { label: '15:00–18:00 (Afternoon)', start: 15, end: 18, count: 0 },
      { label: '18:00–23:00 (Dinner)', start: 18, end: 23, count: 0 },
    ];
    for (const o of orders.results || []) {
      const hr = new Date(o.ordered_at).getUTCHours();
      const w = windows.find((x) => hr >= x.start && hr < x.end);
      if (w) w.count += 1;
    }
    return Response.json({
      ok: true,
      lookback_days: 14,
      blocks: windows.map((w) => {
        const avg = Number((w.count / 14).toFixed(1));
        const floor = Math.max(1, Math.ceil(avg / 15));
        const kitchen = Math.max(1, Math.ceil(avg / 12));
        return { window: w.label, avg_orders: avg, recommended_floor_staff: floor, recommended_kitchen_staff: kitchen, total_recommended: floor + kitchen };
      }),
    });
  }

  if (path === '/api/ai/delivery-intelligence' && method === 'GET') {
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const pending = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM synced_orders WHERE organization_id = ? AND order_type = 'delivery' AND status IN ('pending', 'preparing', 'ready')`
    ).bind(orgId).first<{ cnt: number }>();
    const pCount = Number(pending?.cnt || 0);
    return Response.json({
      ok: true,
      available_drivers: 0,
      on_delivery_drivers: 0,
      pending_delivery_orders: pCount,
      batching_recommended: pCount >= 3,
      recommendation: pCount >= 3 ? `Batch ${pCount} pending delivery orders by zone.` : `Delivery capacity is healthy (${pCount} pending order(s)).`,
    });
  }

  if (path === '/api/ai/proposals' && method === 'GET') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const rows = await env.DB.prepare(
      `SELECT * FROM ai_action_proposals WHERE organization_id = ? ORDER BY created_at DESC LIMIT 50`
    ).bind(orgId).all().catch(() => ({ results: [] }));
    return Response.json({ ok: true, proposals: rows.results || [] });
  }

  if (path === '/api/ai/proposals/generate' && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const proposal = {
      id,
      organization_id: orgId,
      action_type: 'marketing_campaign',
      title: 'Weekend Retention Campaign',
      summary: 'Generate a WhatsApp win-back draft for inactive guests.',
      payload_json: JSON.stringify({ target_segment: 'at_risk', channel: 'whatsapp' }),
      status: 'proposed',
      proposed_by: 'ai_copilot',
      created_at: now,
      updated_at: now,
    };
    await env.DB.prepare(`
      INSERT INTO ai_action_proposals (id, organization_id, action_type, title, summary, payload_json, status, proposed_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'proposed', 'ai_copilot', ?, ?)
    `).bind(id, orgId, proposal.action_type, proposal.title, proposal.summary, proposal.payload_json, now, now).run();
    return Response.json({ ok: true, proposals: [proposal] });
  }

  const decideMatch = path.match(/^\/api\/ai\/proposals\/([^/]+)\/decide$/);
  if (decideMatch && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const proposalId = decodeURIComponent(decideMatch[1]);
    const body = await readJson(request);
    const decision = body.decision === 'approve' || body.decision === 'approved' ? 'approved' : 'rejected';
    const now = new Date().toISOString();
    const row = await env.DB.prepare(
      `SELECT * FROM ai_action_proposals WHERE id = ? AND organization_id = ?`
    ).bind(proposalId, orgId).first<any>();
    if (!row) return Response.json({ error: 'Proposal not found' }, { status: 404 });
    await env.DB.prepare(
      `UPDATE ai_action_proposals SET status = ?, approved_by = ?, updated_at = ? WHERE id = ? AND organization_id = ?`
    ).bind(decision, userId, now, proposalId, orgId).run();
    return Response.json({ ok: true, id: proposalId, status: decision });
  }

  if (path === '/api/ai/marketing/campaigns' && method === 'GET') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const rows = await env.DB.prepare(
      `SELECT * FROM marketing_campaigns WHERE organization_id = ? ORDER BY created_at DESC LIMIT 50`
    ).bind(orgId).all().catch(() => ({ results: [] }));
    return Response.json({ ok: true, campaigns: rows.results || [] });
  }

  if (path === '/api/ai/marketing/draft' && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const body = await readJson(request);
    const channel = ['whatsapp', 'email', 'social'].includes(String(body.channel)) ? String(body.channel) : 'whatsapp';
    const segment = String(body.segment || body.target_segment || 'at_risk').trim();
    const occasion = String(body.occasion || 'Weekend Special').trim();
    const offerCode = String(body.offer_code || 'OIU15').trim();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = `${occasion} — ${segment}`;
    const messageBody = `Celebrate ${occasion} with our chef specials! Use code ${offerCode} on your next order.`;
    await env.DB.prepare(`
      INSERT INTO marketing_campaigns (id, organization_id, title, channel, target_segment, message_body, offer_code, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
    `).bind(id, orgId, title, channel, segment, messageBody, offerCode, now, now).run();
    return Response.json({ ok: true, campaign: { id, title, channel, target_segment: segment, message_body: messageBody, offer_code: offerCode, status: 'draft' } });
  }

  const campApproveMatch = path.match(/^\/api\/ai\/marketing\/campaigns\/([^/]+)\/approve$/);
  if (campApproveMatch && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const id = decodeURIComponent(campApproveMatch[1]);
    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE marketing_campaigns SET status = 'approved', approved_by = ?, updated_at = ? WHERE id = ? AND organization_id = ?`
    ).bind(userId, now, id, orgId).run();
    return Response.json({ ok: true, id, status: 'approved' });
  }

  if (path === '/api/ai/dish-sommelier' && method === 'POST') {
    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;
    const body = await readJson(request);
    const dishName = String(body.name || body.dish_name || 'Chef Special').trim().slice(0, 120);
    await recordCloudAiUsage(env, { orgId, featureKey: 'dishSommelier', modelId: 'local_culinary_engine', tokensIn: 0, tokensOut: 0, latencyMs: 1, status: 'ok' });
    return Response.json({
      ok: true,
      dish_name: dishName,
      heritage_story: `${dishName} is prepared fresh using signature house spices.`,
      flavor_profile: 'Rich, aromatic, and balanced',
      spice_level: 'Medium',
      portion_info: 'Standard single portion',
      allergens: [],
      pairings: ['Spiced Buttermilk (Majjiga)'],
      powered_by: 'local_culinary_engine',
    });
  }

  if (path === '/api/ai/waiter-chat' && method === 'POST') {
    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;
    const body = await readJson(request);
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const lastUser = String(messages[messages.length - 1]?.content || '').trim().slice(0, 500);
    const products = await env.DB.prepare(
      `SELECT id, name, base_price FROM master_products WHERE organization_id = ? AND is_active = 1 LIMIT 5`
    ).bind(orgId).all<any>();
    const recs = (products.results || []).slice(0, 2);
    await recordCloudAiUsage(env, { orgId, featureKey: 'waiterChat', modelId: 'local_culinary_engine', tokensIn: 0, tokensOut: 0, latencyMs: 1, status: 'ok' });
    return Response.json({
      ok: true,
      reply: lastUser
        ? `I'd be happy to help! Popular choices today include ${recs.map((r: any) => r.name).join(' and ') || 'our chef specials'}.`
        : 'Welcome! Ask me for dish recommendations or spice preferences.',
      recommended_dishes: recs.map((r: any) => ({ id: r.id, name: r.name, price: Number(r.base_price) })),
      powered_by: 'local_culinary_engine',
    });
  }

  if (path === '/api/ai/voice-order' && method === 'POST') {
    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;
    const body = await readJson(request);
    const transcript = String(body.transcript || '').trim().slice(0, 1000);
    if (!transcript) return Response.json({ ok: false, error: 'transcript is required' }, { status: 400 });
    const products = await env.DB.prepare(
      `SELECT id, name, base_price FROM master_products WHERE organization_id = ? AND is_active = 1 LIMIT 100`
    ).bind(orgId).all<any>().catch(() => ({ results: [] }));
    const lower = transcript.toLowerCase();
    const matched = (products.results || [])
      .filter((p: any) => p.name && lower.includes(String(p.name).toLowerCase()))
      .slice(0, 10)
      .map((p: any) => ({ product_id: p.id, name: p.name, quantity: 1, unit_price: Number(p.base_price || 0) }));
    const active = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM synced_orders WHERE organization_id = ? AND status IN ('pending', 'preparing', 'active')`
    ).bind(orgId).first<{ cnt: number }>().catch(() => ({ cnt: 0 }));
    await recordCloudAiUsage(env, { orgId, featureKey: 'voiceOrder', modelId: 'local_order_parser', tokensIn: 0, tokensOut: 0, latencyMs: 1, status: 'ok' });
    return Response.json({
      ok: true,
      items: matched,
      estimated_wait_mins: Math.min(45, 8 + Number(active?.cnt || 0) * 3),
      powered_by: 'local_order_parser',
      capabilities: { speech_to_text: false, transcript_parsing: true },
    });
  }

  if (path === '/api/ai/menu/generate-copy' && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;
    const body = await readJson(request);
    const dishName = String(body.dish_name || '').trim().slice(0, 120);
    if (!dishName) return Response.json({ ok: false, error: 'dish_name is required' }, { status: 400 });
    const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'House Special';
    await recordCloudAiUsage(env, { orgId, featureKey: 'menuCopy', modelId: 'local_culinary_engine', tokensIn: 0, tokensOut: 0, latencyMs: 1, status: 'ok' });
    return Response.json({
      ok: true,
      dish_name: dishName,
      descriptions: {
        en: `${dishName} — freshly prepared ${category.toLowerCase()} crafted with signature spices.`,
      },
      powered_by: 'local_culinary_engine',
    });
  }

  if (path === '/api/ai/reviews/draft-reply' && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const accessErr = await enforceCloudAiAccess(env, orgId);
    if (accessErr) return accessErr;
    const body = await readJson(request);
    const reviewText = String(body.review_text || '').trim().slice(0, 1500);
    if (!reviewText) return Response.json({ ok: false, error: 'review_text is required' }, { status: 400 });
    const rating = Math.min(5, Math.max(1, Number(body.rating || 5)));
    const reviewer = typeof body.reviewer_name === 'string' && body.reviewer_name.trim() ? body.reviewer_name.trim() : 'Guest';
    const reply = rating >= 4
      ? `Thank you so much, ${reviewer}! We're thrilled you enjoyed your experience and look forward to welcoming you back soon.`
      : `Thank you for your feedback, ${reviewer}. We take your experience seriously and would love the opportunity to make this right on your next visit.`;
    await recordCloudAiUsage(env, { orgId, featureKey: 'reviewReply', modelId: 'local_culinary_engine', tokensIn: 0, tokensOut: 0, latencyMs: 1, status: 'ok' });
    return Response.json({ ok: true, reply, tone: rating >= 4 ? 'appreciative' : 'empathetic', powered_by: 'local_culinary_engine' });
  }

  if (path === '/api/ai/invoice-ocr' && method === 'POST') {
    if (!isOwnerOrManager(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const body = await readJson(request);
    const text = String(body.raw_text || '');
    const invMatch = text.match(/(?:invoice\s*(?:no|#|number)?[:\s-]+)([A-Z0-9\-\/]{3,32})/i);
    const dateMatch = text.match(/(\d{4}-\d{2}-\d{2}|\d{2}[\/\-]\d{2}[\/\-]\d{4})/);
    const parseNum = (m: RegExpMatchArray | null) => (m?.[1] ? Number(m[1].replace(/,/g, '')) : null);
    const grandTotal = parseNum(text.match(/(?:grand\s*total|net\s*payable|invoice\s*total|total\s*amount)\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i))
      ?? parseNum(text.match(/(?:^|\n)\s*total\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i));
    const explicitSub = parseNum(text.match(/sub[\s\-]*total\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i));
    const cgst = parseNum(text.match(/\bcgst(?:\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i));
    const sgst = parseNum(text.match(/\bsgst(?:\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i));
    const igst = parseNum(text.match(/\bigst(?:\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i));
    const gst = parseNum(text.match(/\b(?:gst|tax|cgst\+sgst)(?:\s*@?\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i));
    const taxAmount = (cgst !== null || sgst !== null) ? Number(((cgst ?? 0) + (sgst ?? 0)).toFixed(2)) : (igst ?? gst);
    const subtotal = explicitSub !== null ? explicitSub : (grandTotal !== null && taxAmount !== null ? Number((grandTotal - taxAmount).toFixed(2)) : null);
    return Response.json({
      ok: true,
      requires_human_review: true,
      invoice_number: invMatch ? invMatch[1].trim() : null,
      invoice_date: dateMatch ? dateMatch[1] : null,
      subtotal,
      tax_amount: taxAmount,
      total_amount: grandTotal,
      duplicate_detected: false,
      extracted_lines: [],
      capabilities: { ocr_image_vision: false, text_parsing: true },
      warnings: ['Text-only parser (image OCR is not enabled). Verify all extracted quantities, GST, and totals before posting to stock.'],
    });
  }

  return null;
}
