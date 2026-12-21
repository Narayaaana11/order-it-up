/**
 * Cloud AI Parity & Budget Enforcement (/api/ai/*)
 */

import { Env } from './pairing';
import { UserMembership, isOrgOwnerOrAdmin } from '../rbac';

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

async function getAiConfig(env: Env, orgId: string): Promise<{ enabled: boolean; model: string; apiKey: string }> {
  const row = await env.DB.prepare(
    `SELECT value_json FROM cloud_settings WHERE organization_id = ? AND branch_id = '' AND key = 'ai_config'`
  ).bind(orgId).first<{ value_json: string }>().catch(() => null);
  if (!row?.value_json) return { enabled: false, model: 'openrouter/free', apiKey: '' };
  try {
    const parsed = JSON.parse(row.value_json);
    return {
      enabled: Boolean(parsed.enabled),
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : 'openrouter/free',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
    };
  } catch {
    return { enabled: false, model: 'openrouter/free', apiKey: '' };
  }
}

async function setAiConfig(env: Env, orgId: string, next: { enabled: boolean; model: string; apiKey: string }): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(`
    INSERT INTO cloud_settings (id, organization_id, branch_id, key, value_json, updated_at)
    VALUES (?, ?, '', 'ai_config', ?, ?)
    ON CONFLICT(organization_id, branch_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).bind(`ai_config:${orgId}`, orgId, JSON.stringify(next), now).run();
}

export interface BudgetCheckResult {
  allowed: boolean;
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

    if (budget && Number(budget.hard_cap_enabled) === 1) {
      const tokenLimit = Number(budget.monthly_token_limit || 0);
      const budgetMicros = Number(budget.monthly_budget_usd_micros || 0);
      if ((tokenLimit > 0 && tokensUsed >= tokenLimit) || (budgetMicros > 0 && costMicros >= budgetMicros)) {
        return {
          allowed: false,
          status: 429,
          code: 'AI_BUDGET_EXCEEDED',
          error: 'Monthly AI token or monetary budget limit exceeded for this organization.',
          tokensUsed,
          tokenLimit,
          costMicros,
          budgetMicros,
        };
      }
    }

    return { allowed: true, tokensUsed, costMicros };
  } catch {
    // Allow fallback when HQ tables are not yet present on an un-migrated DB
    return { allowed: true };
  }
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
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const stored = await getAiConfig(env, orgId);
    if (method === 'GET') {
      return Response.json({
        ok: true,
        enabled: stored.enabled,
        model: stored.model,
        hasApiKey: Boolean(stored.apiKey),
      });
    }
    if (method === 'POST' || method === 'PUT') {
      const body = await readJson(request);
      const next = {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
        model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : stored.model,
        apiKey: typeof body.api_key === 'string' && body.api_key.trim() ? body.api_key.trim() : stored.apiKey,
      };
      await setAiConfig(env, orgId, next);
      return Response.json({ ok: true, enabled: next.enabled, model: next.model, hasApiKey: Boolean(next.apiKey) });
    }
  }

  if (path === '/api/ai/test-connection' && method === 'POST') {
    if (!isOwnerManagerCashier(memberships)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    const body = await readJson(request);
    const stored = await getAiConfig(env, orgId);
    const apiKey = (typeof body.api_key === 'string' && body.api_key.trim()) || stored.apiKey;
    const model = (typeof body.model === 'string' && body.model.trim()) || stored.model;
    if (!apiKey) return Response.json({ ok: false, message: 'Please enter an OpenRouter API key first.' });

    const budgetCheck = await enforceCloudAiBudget(env, orgId);
    if (!budgetCheck.allowed) {
      return Response.json({ ok: false, error: budgetCheck.error, code: budgetCheck.code }, { status: budgetCheck.status || 429 });
    }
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

    const budgetCheck = await enforceCloudAiBudget(env, orgId);
    if (!budgetCheck.allowed) {
      return Response.json({ ok: false, error: budgetCheck.error, code: budgetCheck.code }, { status: budgetCheck.status || 429 });
    }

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

    return Response.json({ ok: true, answer, powered_by: poweredBy, conversation_id: conversationId, configured: Boolean(stored.apiKey) });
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
    const body = await readJson(request);
    const dishName = String(body.name || 'Chef Special').trim();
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
    const body = await readJson(request);
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const lastUser = String(messages[messages.length - 1]?.content || '').trim();
    const products = await env.DB.prepare(
      `SELECT id, name, base_price FROM master_products WHERE organization_id = ? AND is_active = 1 LIMIT 5`
    ).bind(orgId).all<any>();
    const recs = (products.results || []).slice(0, 2);
    return Response.json({
      ok: true,
      reply: lastUser
        ? `I'd be happy to help! Popular choices today include ${recs.map((r: any) => r.name).join(' and ') || 'our chef specials'}.`
        : 'Welcome! Ask me for dish recommendations or spice preferences.',
      recommended_dishes: recs.map((r: any) => ({ id: r.id, name: r.name, price: Number(r.base_price) })),
      powered_by: 'local_culinary_engine',
    });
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
      warnings: ['Verify all extracted quantities, GST, and totals before posting to stock.'],
    });
  }

  return null;
}
