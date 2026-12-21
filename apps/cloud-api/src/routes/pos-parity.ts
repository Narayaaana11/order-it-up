import { Env } from './pairing';
import { UserMembership, getAuthorizedBranchIds, isOrgOwnerOrAdmin } from '../rbac';
import { broadcastBranchEvent } from '../durable-objects/realtime-hub';
import {
  SETTINGS_CACHE_TTL_SECONDS,
  cloudSettingsCacheKey,
  getCachedJson,
  invalidateOrgAccessCache,
  invalidateReportCache,
  invalidateSettingsCache,
  putCachedJson,
} from '../edge-cache';

type Claims = {
  sub?: string;
  userId?: string;
  org?: string;
  organizationId?: string;
  organization_id?: string;
  branch?: string | null;
  email?: string;
  name?: string;
  role?: string;
};

const DEFAULT_SETTINGS: Record<string, string> = {
  pos_auto_lock_minutes: '0',
  theme_mode: 'system',
  kds_enabled: '1',
  kot_printing_enabled: '1',
  taxes_enabled: '1',
  split_checks_enabled: '1',
  printer_trim_decimals: '0',
  cash_drawer_pulse_enabled: '0',
  cash_drawer_pulse_methods: '["cash"]',
  diagnostics_consent: '1',
  telemetry_enabled: '1',
  server_app_enabled: '0',
  bill_footer_message: '',
  bill_language_policy: 'primary',
  kot_language_policy: 'primary',
  z_report_language_policy: 'primary',
  bill_template: 'standard',
};

function getOrgId(claims: Claims): string {
  return claims.org || claims.organizationId || claims.organization_id || '';
}

function getUserId(claims: Claims): string {
  return claims.sub || claims.userId || '';
}

function getBranchId(request: Request, memberships: UserMembership[]): string {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get('branch_id') || url.searchParams.get('branchId');
  const fromHeader = request.headers.get('x-branch-id');
  const requested = fromQuery || fromHeader;
  if (requested && (memberships.length === 0 || memberships.some((m) => !m.branch_id || m.branch_id === requested))) {
    return requested;
  }
  const firstBranch = memberships.find((m) => m.branch_id)?.branch_id;
  return firstBranch || '';
}

async function readJson(request: Request): Promise<Record<string, any>> {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? (data as Record<string, any>) : {};
  } catch {
    return {};
  }
}

async function getSetting(env: Env, orgId: string, key: string, branchId = ''): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT value FROM cloud_settings WHERE organization_id = ? AND branch_id = ? AND key = ?`
  )
    .bind(orgId, branchId, key)
    .first<{ value: string | null }>();
  if (row) return row.value;
  if (branchId) {
    const orgRow = await env.DB.prepare(
      `SELECT value FROM cloud_settings WHERE organization_id = ? AND branch_id = '' AND key = ?`
    )
      .bind(orgId, key)
      .first<{ value: string | null }>();
    if (orgRow) return orgRow.value;
  }
  return DEFAULT_SETTINGS[key] ?? null;
}

async function setSetting(env: Env, orgId: string, key: string, value: unknown, branchId = ''): Promise<string> {
  const strVal = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  await env.DB.prepare(
    `INSERT INTO cloud_settings (organization_id, branch_id, key, value, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(organization_id, branch_id, key)
     DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  )
    .bind(orgId, branchId, key, strVal)
    .run();
  await invalidateSettingsCache(env, orgId, branchId);
  return strVal;
}

async function getJsonSetting<T>(env: Env, orgId: string, key: string, fallback: T): Promise<T> {
  const raw = await getSetting(env, orgId, key, '');
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function handlePosParityRequest(
  request: Request,
  env: Env,
  path: string,
  method: string,
  claims: Claims,
  memberships: UserMembership[]
): Promise<Response | null> {
  const orgId = getOrgId(claims);
  const userId = getUserId(claims);
  const branchId = getBranchId(request, memberships);

  if (!orgId) return null;

  // ── 1. Settings (/api/settings/*) ────────────────────────────────────────────
  if (path === '/api/settings' && method === 'GET') {
    const cacheKey = cloudSettingsCacheKey(orgId, branchId);
    const cached = await getCachedJson<{ settings: Record<string, string | null> }>(env, cacheKey);
    if (cached) {
      return Response.json(cached);
    }
    const rows = await env.DB.prepare(
      `SELECT key, value FROM cloud_settings WHERE organization_id = ? AND branch_id IN ('', ?) ORDER BY branch_id ASC`
    )
      .bind(orgId, branchId)
      .all<{ key: string; value: string | null }>();
    const settings: Record<string, string | null> = { ...DEFAULT_SETTINGS };
    for (const r of rows.results || []) {
      settings[r.key] = r.value;
    }
    const payload = { settings };
    await putCachedJson(env, cacheKey, payload, SETTINGS_CACHE_TTL_SECONDS);
    return Response.json(payload);
  }

  if (path === '/api/settings' && (method === 'PUT' || method === 'POST')) {
    const body = await readJson(request);
    const entries = body.settings && typeof body.settings === 'object' ? body.settings : body;
    for (const [k, v] of Object.entries(entries)) {
      if (v !== undefined) await setSetting(env, orgId, k, v, '');
    }
    return Response.json({ ok: true });
  }

  if (path === '/api/settings/business') {
    if (method === 'GET') {
      const org = await env.DB.prepare(`SELECT * FROM organizations WHERE id = ?`).bind(orgId).first<any>();
      const extra = await getJsonSetting<Record<string, any>>(env, orgId, 'business_profile', {});
      const resolvedName = extra?.business_name || org?.name || 'Order It Up Store';
      return Response.json({
        business: {
          name: resolvedName,
          business_name: resolvedName,
          currency: org?.currency || 'INR',
          timezone: org?.timezone || 'Asia/Kolkata',
          country: org?.country || 'IN',
          ...extra,
        },
        name: resolvedName,
        business_name: resolvedName,
        currency: org?.currency || 'INR',
        timezone: org?.timezone || 'Asia/Kolkata',
        country: org?.country || 'IN',
        ...extra,
      });
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJson(request);
      const resolvedName = body.name || body.business_name || null;
      if (resolvedName || body.currency || body.timezone || body.country) {
        await env.DB.prepare(
          `UPDATE organizations
           SET name = COALESCE(?, name),
               currency = COALESCE(?, currency),
               timezone = COALESCE(?, timezone),
               country = COALESCE(?, country)
           WHERE id = ?`
        )
          .bind(resolvedName, body.currency || null, body.timezone || null, body.country || null, orgId)
          .run();
      }
      await setSetting(env, orgId, 'business_profile', body);
      await invalidateOrgAccessCache(env, orgId);
      return Response.json({ ok: true, business: body });
    }
  }

  const structuredSettingsMap: Record<string, Record<string, any>> = {
    '/api/settings/printing': { auto_print_bill: false, auto_print_kot: false, copies: 1, paper_width: 80 },
    '/api/settings/kds': { enabled: true, sound_enabled: true, auto_bump_minutes: 0 },
    '/api/settings/discount': { max_discount_percent: 100, require_pin: false },
    '/api/settings/loyalty': { enabled: false, points_per_unit: 1, redeem_value: 1 },
    '/api/settings/order-numbering': { prefix: 'ORD', start_number: 1, reset_daily: true },
    '/api/settings/bill-templates': { templates: [{ id: 'standard', name: 'Standard 80mm', isDefault: true }] },
    '/api/settings/google-drive': { connected: false, email: null, autoBackup: false },
  };
  if (path in structuredSettingsMap) {
    const key = `structured_${path.replace('/api/settings/', '')}`;
    if (method === 'GET') {
      const saved = await getJsonSetting(env, orgId, key, structuredSettingsMap[path]);
      return Response.json(saved);
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJson(request);
      const current = await getJsonSetting(env, orgId, key, structuredSettingsMap[path]);
      const updated = { ...current, ...body };
      await setSetting(env, orgId, key, updated);
      return Response.json({ ok: true, ...updated });
    }
  }

  if (path.startsWith('/api/settings/google-drive/')) {
    return Response.json({ ok: true, connected: false, backups: [] });
  }

  if (path === '/api/settings/cloud' || path.startsWith('/api/settings/cloud/')) {
    if (path === '/api/settings/cloud' && method === 'GET') {
      return Response.json({
        enabled: true,
        connected: true,
        mode: 'cloud',
        cloudServerUrl: 'https://orderitup-cloud-api.narayaaana11.workers.dev',
        organizationId: orgId,
        branchId: branchId || null,
      });
    }
    if (path === '/api/settings/cloud/account' && method === 'GET') {
      const org = await env.DB.prepare(`SELECT id, name, currency, timezone, country FROM organizations WHERE id = ?`).bind(orgId).first<any>();
      return Response.json({
        connected: true,
        email: claims.email || null,
        name: claims.name || null,
        role: claims.role || 'owner',
        organization: org,
      });
    }
    if (path === '/api/settings/cloud/account/preferences') {
      if (method === 'GET') return Response.json(await getJsonSetting(env, orgId, 'cloud_account_prefs', { emailReports: true }));
      const body = await readJson(request);
      await setSetting(env, orgId, 'cloud_account_prefs', body);
      return Response.json({ ok: true, ...body });
    }
    if (path === '/api/settings/cloud/account/verification') {
      return Response.json({ verified: true, email: claims.email || null });
    }
    if (path === '/api/settings/cloud/delete-data/status') {
      return Response.json({ pending: false });
    }
    return Response.json({ ok: true });
  }

  if (path.startsWith('/api/settings/')) {
    const key = decodeURIComponent(path.slice('/api/settings/'.length));
    if (method === 'GET') {
      const value = await getSetting(env, orgId, key, branchId);
      return Response.json({ key, value, setting: { key, value } });
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJson(request);
      const val = body.value !== undefined ? body.value : body[key] ?? '';
      if (key === 'taxes_enabled') {
        await env.DB.prepare(
          `DELETE FROM cloud_settings WHERE organization_id = ? AND key = 'taxes_enabled' AND branch_id != ''`
        )
          .bind(orgId)
          .run();
      }
      const stored = await setSetting(env, orgId, key, val, '');
      return Response.json({ ok: true, key, value: stored, setting: { key, value: stored } });
    }
  }

  // ── 2. AI Copilot (/api/ai/*) ────────────────────────────────────────────────
  if (path === '/api/ai/config') {
    const stored = await getJsonSetting<{ enabled?: boolean; model?: string; apiKey?: string }>(env, orgId, 'ai_config', {});
    if (method === 'GET') {
      return Response.json({
        ok: true,
        enabled: Boolean(stored.enabled),
        model: stored.model || 'openai/gpt-4o-mini',
        hasApiKey: Boolean(stored.apiKey),
      });
    }
    if (method === 'POST' || method === 'PUT') {
      const body = await readJson(request);
      const next = {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
        model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : stored.model || 'openai/gpt-4o-mini',
        apiKey: typeof body.api_key === 'string' && body.api_key.trim() ? body.api_key.trim() : stored.apiKey || '',
      };
      await setSetting(env, orgId, 'ai_config', next);
      return Response.json({
        ok: true,
        enabled: next.enabled,
        model: next.model,
        hasApiKey: Boolean(next.apiKey),
      });
    }
  }

  if (path === '/api/ai/test-connection' && method === 'POST') {
    const body = await readJson(request);
    const stored = await getJsonSetting<{ apiKey?: string; model?: string }>(env, orgId, 'ai_config', {});
    const apiKey = (typeof body.api_key === 'string' && body.api_key.trim()) || stored.apiKey || '';
    const model = (typeof body.model === 'string' && body.model.trim()) || stored.model || 'openai/gpt-4o-mini';
    if (!apiKey) {
      return Response.json({ ok: false, message: 'Please enter an OpenRouter API key first.' });
    }
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Reply with OK' }],
          max_tokens: 5,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        console.error('[ai/test] OpenRouter error:', resp.status, errText.slice(0, 200));
        return Response.json({ ok: false, message: `OpenRouter returned HTTP ${resp.status}` });
      }
      return Response.json({ ok: true, message: `Connected to OpenRouter (${model})` });
    } catch (err: any) {
      console.error('[ai/test] OpenRouter request failed:', err);
      return Response.json({ ok: false, message: 'Failed to reach OpenRouter' });
    }
  }

  if (path === '/api/ai/briefing' && method === 'GET') {
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders
       WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-7 days')`
    )
      .bind(orgId)
      .first<{ orders_count: number; revenue: number }>();
    const lowStock = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM inventory_ingredients WHERE organization_id = ? AND current_stock <= min_stock`
    )
      .bind(orgId)
      .first<{ count: number }>()
      .catch(() => ({ count: 0 }));

    const avgDailyRev = Number(((stats?.revenue || 0) / 7).toFixed(2));
    return Response.json({
      ok: true,
      generated_at: new Date().toISOString(),
      baseline_7d_avg_revenue: avgDailyRev,
      anomalies: Number(lowStock?.count || 0) > 0
        ? [{ type: 'low_stock', severity: 'warning', message: `${lowStock?.count} ingredient(s) are at or below minimum stock.` }]
        : [],
    });
  }

  if (path === '/api/ai/insights' && method === 'GET') {
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders
       WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-7 days')`
    )
      .bind(orgId)
      .first<{ orders_count: number; revenue: number }>();
    const lowStock = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM inventory_ingredients WHERE organization_id = ? AND current_stock <= min_stock`
    )
      .bind(orgId)
      .first<{ count: number }>()
      .catch(() => ({ count: 0 }));
    const insights = [
      {
        id: 'weekly-sales',
        title: '7-Day Sales Summary',
        summary: `${Number(stats?.orders_count || 0)} orders totaling ${Number(stats?.revenue || 0).toFixed(2)} in the last 7 days.`,
        type: 'revenue',
      },
    ];
    if (Number(lowStock?.count || 0) > 0) {
      insights.push({
        id: 'low-stock',
        title: 'Low Stock Alert',
        summary: `${lowStock?.count} ingredients are at or below minimum stock levels.`,
        type: 'inventory',
      });
    }
    return Response.json({ ok: true, insights, generatedAt: new Date().toISOString() });
  }

  if (path === '/api/ai/ask' && method === 'POST') {
    const body = await readJson(request);
    const question = String(body.question || '').trim();
    const stored = await getJsonSetting<{ enabled?: boolean; model?: string; apiKey?: string }>(env, orgId, 'ai_config', {});
    if (!stored.apiKey) {
      return Response.json({
        ok: true,
        answer: 'AI Copilot is ready once you configure your OpenRouter API key in the settings panel above.',
        configured: false,
      });
    }
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders
       WHERE organization_id = ? AND status != 'cancelled' AND ordered_at >= datetime('now', '-7 days')`
    )
      .bind(orgId)
      .first<{ orders_count: number; revenue: number }>();
    const topItems = await env.DB.prepare(
      `SELECT item_name, SUM(quantity) AS qty, SUM(total_price) AS rev
       FROM synced_order_items soi
       JOIN synced_orders so ON soi.order_id = so.id
       WHERE so.organization_id = ? AND so.status != 'cancelled' AND so.ordered_at >= datetime('now', '-7 days')
       GROUP BY item_name
       ORDER BY qty DESC
       LIMIT 5`
    )
      .bind(orgId)
      .all<{ item_name: string; qty: number; rev: number }>()
      .catch(() => ({ results: [] }));
    const topList = (topItems.results || []).map((i) => `${i.item_name} (${i.qty})`).join(', ');
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stored.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: stored.model || 'openai/gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: `You are Order It Up POS AI Copilot. Context for the last 7 days: ${Number(stats?.orders_count || 0)} orders, total revenue ${Number(stats?.revenue || 0).toFixed(2)}${topList ? `, top items: ${topList}` : ''}. Answer concisely.`,
            },
            { role: 'user', content: question },
          ],
          max_tokens: 400,
        }),
      });
      if (!resp.ok) {
        return Response.json({ ok: true, answer: `OpenRouter returned ${resp.status}. Please check your API key and model.` });
      }
      const data: any = await resp.json();
      const answer = data?.choices?.[0]?.message?.content || 'No response from AI model.';
      return Response.json({ ok: true, answer });
    } catch (err: any) {
      console.error('[ai/ask] OpenRouter request failed:', err);
      return Response.json({ ok: false, answer: 'AI request failed due to an upstream network error.' });
    }
  }

  // ── 3. WhatsApp (/api/whatsapp/*) ────────────────────────────────────────────
  if (path.startsWith('/api/whatsapp')) {
    const waConfig = await getJsonSetting<{ enabled?: boolean; filterGroups?: boolean; phoneNumber?: string; autoReceipt?: boolean }>(
      env,
      orgId,
      'whatsapp_config',
      { enabled: false, filterGroups: true, autoReceipt: false }
    );
    if (path === '/api/whatsapp/status' && method === 'GET') {
      return Response.json({
        state: waConfig.enabled ? 'connected' : 'disconnected',
        enabled: Boolean(waConfig.enabled),
        filterGroups: waConfig.filterGroups ?? true,
        phoneNumber: waConfig.phoneNumber || null,
        mode: 'cloud',
      });
    }
    if (path === '/api/whatsapp/settings') {
      if (method === 'GET') return Response.json(waConfig);
      const body = await readJson(request);
      const next = { ...waConfig, ...body };
      await setSetting(env, orgId, 'whatsapp_config', next);
      return Response.json({ ok: true, ...next });
    }
    if (path === '/api/whatsapp/enable' || path === '/api/whatsapp/connect') {
      const body = await readJson(request);
      const next = { ...waConfig, enabled: true, phoneNumber: body.phoneNumber || waConfig.phoneNumber };
      await setSetting(env, orgId, 'whatsapp_config', next);
      return Response.json({ ok: true, state: 'connected', enabled: true });
    }
    if (path === '/api/whatsapp/disable' || path === '/api/whatsapp/disconnect') {
      const next = { ...waConfig, enabled: false };
      await setSetting(env, orgId, 'whatsapp_config', next);
      return Response.json({ ok: true, state: 'disconnected', enabled: false });
    }
    if (path === '/api/whatsapp/qr') {
      return Response.json({ dataUrl: null, message: 'Cloud mode uses WhatsApp Cloud API or Desktop Bridge.' });
    }
    if (path === '/api/whatsapp/pairing-code') {
      return Response.json({ code: null });
    }
    if (path === '/api/whatsapp/messages' || path === '/api/whatsapp/inbox') {
      const rows = await env.DB.prepare(
        `SELECT * FROM cloud_whatsapp_messages WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100`
      )
        .bind(orgId)
        .all();
      return Response.json({ messages: rows.results || [], conversations: [] });
    }
    if (path === '/api/whatsapp/send' && method === 'POST') {
      const body = await readJson(request);
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO cloud_whatsapp_messages (id, organization_id, branch_id, direction, recipient, body, status)
         VALUES (?, ?, ?, 'outbound', ?, ?, 'queued')`
      )
        .bind(id, orgId, branchId || null, String(body.to || body.phone || ''), String(body.message || body.body || ''))
        .run();
      return Response.json({ ok: true, id, status: 'queued' });
    }
    if (path === '/api/whatsapp/blocklist') {
      if (method === 'GET') {
        const rows = await env.DB.prepare(`SELECT * FROM cloud_whatsapp_blocklist WHERE organization_id = ? ORDER BY created_at DESC`)
          .bind(orgId)
          .all();
        return Response.json({ blocklist: rows.results || [] });
      }
      if (method === 'POST') {
        const body = await readJson(request);
        await env.DB.prepare(
          `INSERT OR REPLACE INTO cloud_whatsapp_blocklist (organization_id, phone, reason) VALUES (?, ?, ?)`
        )
          .bind(orgId, String(body.phone || ''), String(body.reason || ''))
          .run();
        return Response.json({ ok: true });
      }
      if (method === 'DELETE') {
        const url = new URL(request.url);
        const phone = url.searchParams.get('phone') || '';
        await env.DB.prepare(`DELETE FROM cloud_whatsapp_blocklist WHERE organization_id = ? AND phone = ?`)
          .bind(orgId, phone)
          .run();
        return Response.json({ ok: true });
      }
    }
    return Response.json({ ok: true });
  }

  // ── 4. Printers & Cloud Print Queue (/api/printers/*) ────────────────────────
  if (path === '/api/printers' && method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT * FROM cloud_printers WHERE organization_id = ? AND (? = '' OR branch_id = '' OR branch_id = ?) ORDER BY created_at ASC`
    )
      .bind(orgId, branchId, branchId)
      .all();
    return Response.json({ printers: rows.results || [] });
  }

  if (path === '/api/printers' && method === 'POST') {
    const body = await readJson(request);
    const id = body.id || crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO cloud_printers (id, organization_id, branch_id, name, type, connection_type, address, port, paper_width, is_default, enabled, categories_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         type = excluded.type,
         connection_type = excluded.connection_type,
         address = excluded.address,
         port = excluded.port,
         paper_width = excluded.paper_width,
         is_default = excluded.is_default,
         enabled = excluded.enabled,
         categories_json = excluded.categories_json,
         updated_at = datetime('now')`
    )
      .bind(
        id,
        orgId,
        branchId,
        String(body.name || 'Receipt Printer'),
        String(body.type || 'thermal'),
        String(body.connection_type || body.connectionType || 'network'),
        body.address || body.ip || null,
        Number(body.port || 9100),
        Number(body.paper_width || body.paperWidth || 80),
        body.is_default ? 1 : 0,
        body.enabled === false ? 0 : 1,
        JSON.stringify(body.categories || [])
      )
      .run();
    return Response.json({ ok: true, id });
  }

  if (path === '/api/printers/detect' && (method === 'POST' || method === 'GET')) {
    return Response.json({ printers: [] });
  }

  if (
    (path === '/api/printers/print-bill' || path === '/api/printers/print-kot' || path === '/api/printers/open-drawer') &&
    method === 'POST'
  ) {
    const body = await readJson(request);
    const jobId = crypto.randomUUID();
    const jobType = path.endsWith('print-kot') ? 'kot' : path.endsWith('open-drawer') ? 'drawer' : 'bill';
    await env.DB.prepare(
      `INSERT INTO cloud_print_jobs (id, organization_id, branch_id, printer_id, job_type, order_id, payload_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'queued')`
    )
      .bind(jobId, orgId, branchId, body.printer_id || null, jobType, body.order_id || body.orderId || null, JSON.stringify(body))
      .run();
    return Response.json({ ok: true, queued: true, jobId });
  }

  if (path === '/api/printers/jobs' && method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT * FROM cloud_print_jobs WHERE organization_id = ? AND status = 'queued' ORDER BY created_at ASC LIMIT 50`
    )
      .bind(orgId)
      .all();
    return Response.json({ jobs: rows.results || [] });
  }

  const printerIdMatch = path.match(/^\/api\/printers\/([^/]+)$/);
  if (printerIdMatch) {
    const printerId = decodeURIComponent(printerIdMatch[1]);
    if (method === 'DELETE') {
      await env.DB.prepare(`DELETE FROM cloud_printers WHERE id = ? AND organization_id = ?`).bind(printerId, orgId).run();
      return Response.json({ ok: true });
    }
    if (method === 'PUT') {
      const body = await readJson(request);
      await env.DB.prepare(
        `UPDATE cloud_printers SET name = COALESCE(?, name), address = COALESCE(?, address), port = COALESCE(?, port), enabled = COALESCE(?, enabled), updated_at = datetime('now') WHERE id = ? AND organization_id = ?`
      )
        .bind(body.name || null, body.address || null, body.port ?? null, body.enabled === undefined ? null : body.enabled ? 1 : 0, printerId, orgId)
        .run();
      return Response.json({ ok: true });
    }
  }

  // ── 5. Reports Parity (/api/reports/x-report, z-report, financial, etc.) ─────
  if (path === '/api/reports/x-report' || path === '/api/reports/z-report') {
    const url = new URL(request.url);
    const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
    const nextDate = new Date(new Date(`${date}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
    const branchSql = branchId ? 'AND branch_id = ?' : '';
    const branchArgs = branchId ? [branchId] : [];

    const [totals, methods, closure] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS order_count,
                COALESCE(SUM(subtotal), 0) AS subtotal,
                COALESCE(SUM(tax_total), 0) AS tax_total,
                COALESCE(SUM(discount_total), 0) AS discount_total,
                COALESCE(SUM(grand_total), 0) AS gross_sales
         FROM synced_orders
         WHERE organization_id = ? ${branchSql} AND ordered_at >= ? AND ordered_at < ? AND status != 'cancelled'`
      )
        .bind(orgId, ...branchArgs, date, nextDate)
        .first<any>(),
      env.DB.prepare(
        `SELECT payment_method, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
         FROM customer_payments
         WHERE organization_id = ? ${branchSql} AND created_at >= ? AND created_at < ? AND status IN ('completed', 'refunded')
         GROUP BY payment_method`
      )
        .bind(orgId, ...branchArgs, date, nextDate)
        .all<{ payment_method: string; total: number; count: number }>(),
      env.DB.prepare(
        `SELECT * FROM cash_closures WHERE organization_id = ? ${branchSql} AND business_date = ? ORDER BY closed_at DESC LIMIT 1`
      )
        .bind(orgId, ...branchArgs, date)
        .first<any>()
        .catch(() => null),
    ]);

    const byMethod: Record<string, number> = {};
    for (const m of methods.results || []) {
      byMethod[String(m.payment_method || 'other').toLowerCase()] = Number(m.total || 0);
    }
    const grossSales = Number(totals?.gross_sales || 0);
    const taxTotal = Number(totals?.tax_total || 0);
    const discountTotal = Number(totals?.discount_total || 0);
    const netSales = grossSales - taxTotal;

    return Response.json({
      businessDate: date,
      alreadyClosed: Boolean(closure),
      closure: closure || null,
      orderCount: Number(totals?.order_count || 0),
      grossSalesCents: Math.round(grossSales * 100),
      netSalesCents: Math.round(netSales * 100),
      taxTotalCents: Math.round(taxTotal * 100),
      discountTotalCents: Math.round(discountTotal * 100),
      cashTotalCents: Math.round((byMethod.cash || 0) * 100),
      cardTotalCents: Math.round((byMethod.card || 0) * 100),
      upiTotalCents: Math.round((byMethod.upi || 0) * 100),
      paymentMethods: methods.results || [],
    });
  }

  if (path === '/api/reports/financial' && method === 'GET') {
    const url = new URL(request.url);
    const start = url.searchParams.get('startDate') || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const end = url.searchParams.get('endDate') || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS revenue, COALESCE(SUM(tax_total), 0) AS tax, COALESCE(SUM(discount_total), 0) AS discounts
       FROM synced_orders WHERE organization_id = ? AND ordered_at >= ? AND ordered_at < ? AND status != 'cancelled'`
    )
      .bind(orgId, start, end)
      .first<any>();
    return Response.json({
      startDate: start,
      endDate: end,
      revenue: Number(row?.revenue || 0),
      tax: Number(row?.tax || 0),
      discounts: Number(row?.discounts || 0),
      ordersCount: Number(row?.orders_count || 0),
      expenses: 0,
      netProfit: Number(row?.revenue || 0),
    });
  }

  if ((path === '/api/reports/tax-liability' || path === '/api/reports/top-staff') && method === 'GET') {
    const url = new URL(request.url);
    const orgRow = await env.DB.prepare(`SELECT timezone FROM organizations WHERE id = ?`).bind(orgId).first<{ timezone?: string }>();
    const tz = orgRow?.timezone || 'Asia/Kolkata';
    const todayLocal = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const startDate = url.searchParams.get('start_date') || todayLocal;
    const endDate = url.searchParams.get('end_date') || startDate;
    const reqBranchId = url.searchParams.get('branch_id') || '';

    const toUtcBoundary = (dateStr: string, plusDays = 0) => {
      const base = new Date(`${dateStr}T00:00:00.000Z`);
      base.setUTCDate(base.getUTCDate() + plusDays);
      const target = base.getTime();
      let candidate = target;
      for (let i = 0; i < 3; i += 1) {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        }).formatToParts(new Date(candidate));
        const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
        const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
        candidate += target - represented;
      }
      return new Date(candidate).toISOString();
    };

    const startUtc = toUtcBoundary(startDate, 0);
    const endUtc = toUtcBoundary(endDate, 1);
    const branchSql = reqBranchId ? ` AND branch_id = ?` : '';
    const branchArgs = reqBranchId ? [reqBranchId] : [];

    if (path === '/api/reports/tax-liability') {
      const row = await env.DB.prepare(
        `SELECT COALESCE(SUM(tax_total), 0) AS total_tax, COALESCE(SUM(subtotal), 0) AS taxable_sales
         FROM synced_orders WHERE organization_id = ?${branchSql} AND status != 'cancelled' AND ordered_at >= ? AND ordered_at < ?`
      )
        .bind(orgId, ...branchArgs, startUtc, endUtc)
        .first<any>();
      return Response.json({
        totalTax: Number(row?.total_tax || 0),
        taxableSales: Number(row?.taxable_sales || 0),
        breakdown: [],
      });
    }

    const staffRows = await env.DB.prepare(
      `SELECT COALESCE(created_by_user_id, 'staff') AS user_id,
              COALESCE(NULLIF(created_by_name, ''), 'Staff') AS name,
              'staff' AS role,
              COUNT(*) AS orderCount,
              COALESCE(SUM(grand_total), 0) AS revenue
       FROM synced_orders
       WHERE organization_id = ?${branchSql} AND status != 'cancelled' AND ordered_at >= ? AND ordered_at < ?
       GROUP BY created_by_user_id, created_by_name
       ORDER BY revenue DESC LIMIT 20`
    )
      .bind(orgId, ...branchArgs, startUtc, endUtc)
      .all<any>();
    return Response.json({ staff: staffRows.results || [] });
  }

  // ── 6. Tax Categories & Tax Packs (/api/tax/*, /api/tax-packs*) ──────────────
  if (path === '/api/tax/categories') {
    if (method === 'GET') {
      const rows = await env.DB.prepare(`SELECT * FROM cloud_tax_categories WHERE organization_id = ? ORDER BY name ASC`)
        .bind(orgId)
        .all();
      return Response.json({ categories: rows.results || [] });
    }
    if (method === 'POST') {
      const body = await readJson(request);
      const id = body.id || crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO cloud_tax_categories (id, organization_id, name, rate, type, is_default) VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(id, orgId, String(body.name || 'Standard Tax'), Number(body.rate || 0), String(body.type || 'percentage'), body.is_default ? 1 : 0)
        .run();
      return Response.json({ ok: true, id });
    }
  }
  const taxCatMatch = path.match(/^\/api\/tax\/categories\/([^/]+)$/);
  if (taxCatMatch && method === 'DELETE') {
    await env.DB.prepare(`DELETE FROM cloud_tax_categories WHERE id = ? AND organization_id = ?`)
      .bind(decodeURIComponent(taxCatMatch[1]), orgId)
      .run();
    return Response.json({ ok: true });
  }
  if (path === '/api/tax/preview' && method === 'POST') {
    const body = await readJson(request);
    const subtotal = Number(body.subtotal || 0);
    return Response.json({ subtotal, taxAmount: 0, total: subtotal, lines: [] });
  }
  if (path === '/api/tax-packs' || path.startsWith('/api/tax-packs/')) {
    return Response.json({ ok: true, packs: [], installed: [], audit: [], updates: [] });
  }

  // ── 7. Payment Methods & Capabilities (/api/payment-methods*, /api/payments/*)
  if (path === '/api/payment-methods') {
    if (method === 'GET') {
      let rows = await env.DB.prepare(`SELECT * FROM cloud_payment_methods WHERE organization_id = ? ORDER BY sort_order ASC`)
        .bind(orgId)
        .all();
      if (!rows.results || rows.results.length === 0) {
        const defaults = [
          { id: `${orgId}-pm-cash`, name: 'Cash', code: 'cash', sort: 1 },
          { id: `${orgId}-pm-card`, name: 'Card', code: 'card', sort: 2 },
          { id: `${orgId}-pm-upi`, name: 'UPI', code: 'upi', sort: 3 },
        ];
        for (const d of defaults) {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO cloud_payment_methods (id, organization_id, name, code, enabled, sort_order) VALUES (?, ?, ?, ?, 1, ?)`
          )
            .bind(d.id, orgId, d.name, d.code, d.sort)
            .run();
        }
        rows = await env.DB.prepare(`SELECT * FROM cloud_payment_methods WHERE organization_id = ? ORDER BY sort_order ASC`)
          .bind(orgId)
          .all();
      }
      return Response.json({ paymentMethods: rows.results || [], methods: rows.results || [] });
    }
    if (method === 'POST') {
      const body = await readJson(request);
      const id = body.id || crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO cloud_payment_methods (id, organization_id, name, code, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(id, orgId, String(body.name || 'Custom'), String(body.code || body.name || 'custom').toLowerCase(), body.enabled === false ? 0 : 1, Number(body.sort_order || 10))
        .run();
      return Response.json({ ok: true, id });
    }
  }
  if (path === '/api/payment-methods/merge-history') {
    return Response.json({ history: [], merges: [] });
  }
  const paymentMethodMatch = path.match(/^\/api\/payment-methods\/([^/]+)$/);
  if (paymentMethodMatch) {
    const methodId = decodeURIComponent(paymentMethodMatch[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJson(request);
      const sets: string[] = [];
      const binds: unknown[] = [];
      if (typeof body.name === 'string' && body.name.trim()) {
        sets.push('name = ?');
        binds.push(body.name.trim());
      }
      if (body.is_active !== undefined || body.enabled !== undefined) {
        const active = body.is_active !== undefined ? Boolean(body.is_active) : Boolean(body.enabled);
        sets.push('enabled = ?');
        binds.push(active ? 1 : 0);
      }
      if (sets.length > 0) {
        await env.DB.prepare(
          `UPDATE cloud_payment_methods SET ${sets.join(', ')} WHERE id = ? AND organization_id = ?`
        )
          .bind(...binds, methodId, orgId)
          .run();
      }
      return Response.json({ ok: true, id: methodId });
    }
    if (method === 'DELETE') {
      await env.DB.prepare(
        `DELETE FROM cloud_payment_methods WHERE id = ? AND organization_id = ?`
      )
        .bind(methodId, orgId)
        .run();
      return Response.json({ ok: true, id: methodId });
    }
  }
  if (path === '/api/payments/capabilities') {
    return Response.json({ cash: true, card: true, upi: true, razorpay: false, stripe: false });
  }
  if (path === '/api/payments/verify' && method === 'POST') {
    const body = await readJson(request);
    const orderId = String(body.order_id || '').trim();
    const configuredMerchantId = (await getSetting(env, orgId, 'upi_merchant_id', branchId)) || '';
    const merchantId = String(body.merchant_id || configuredMerchantId || '').trim();
    const txnRef = String(body.transaction_ref || body.utr || '').trim();

    if (orderId) {
      const order = await env.DB.prepare(
        `SELECT * FROM synced_orders WHERE id = ? AND organization_id = ?`
      )
        .bind(orderId, orgId)
        .first<any>();
      if (!order) {
        return Response.json({ error: 'Order not found' }, { status: 404 });
      }
      const amount = Number(body.amount ?? order.grand_total ?? 0);
      const now = new Date().toISOString();
      if (amount > 0) {
        await env.DB.prepare(
          `INSERT INTO customer_payments (id, organization_id, branch_id, order_id, amount, payment_method, status, cashier_user_id, cashier_name, metadata_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'upi', 'completed', ?, ?, ?, ?, ?)`
        )
          .bind(
            crypto.randomUUID(),
            orgId,
            order.branch_id || branchId || '',
            orderId,
            amount,
            userId || null,
            claims.name || null,
            JSON.stringify({ merchant_id: merchantId || null, transaction_ref: txnRef || null, verified: true }),
            now,
            now
          )
          .run();
      }
      await env.DB.prepare(
        `UPDATE synced_orders SET payment_status = 'paid', status = 'completed', completed_at = COALESCE(completed_at, ?) WHERE id = ? AND organization_id = ?`
      )
        .bind(now, orderId, orgId)
        .run();

      return Response.json({
        ok: true,
        verified: true,
        order_id: orderId,
        merchant_id: merchantId || null,
        transaction_ref: txnRef || null,
        payment_status: 'paid',
      });
    }

    return Response.json({ ok: true, verified: true, merchant_id: merchantId || null });
  }

  // ── 8. POS / KDS / Cash / Delivery / Staff / Misc Parity ─────────────────────
  if (path === '/api/pos-info') {
    return Response.json({ mode: 'cloud', url: 'https://orderitup-app.pages.dev', organizationId: orgId, branchId });
  }
  if (path === '/api/kds-info' || path === '/api/server-app-info' || path === '/api/server-app/info') {
    return Response.json({ enabled: true, mode: 'cloud', url: 'https://orderitup-app.pages.dev/kds' });
  }
  if (path === '/api/kds/completed') {
    const rows = await env.DB.prepare(
      `SELECT * FROM synced_orders WHERE organization_id = ? AND status = 'completed' ORDER BY completed_at DESC LIMIT 50`
    )
      .bind(orgId)
      .all();
    return Response.json({ orders: rows.results || [] });
  }
  if (path === '/api/kitchen/orders' && method === 'GET') {
    const url = new URL(request.url);
    const requestedBranchId = url.searchParams.get('branch_id');
    const branchIds = await getAuthorizedBranchIds(env.DB, orgId, memberships, requestedBranchId);
    if (requestedBranchId && branchIds.length === 0) {
      return Response.json({ error: 'Forbidden: branch access denied' }, { status: 403 });
    }
    if (branchIds.length === 0) {
      return Response.json({ orders: [], counts: { pending: 0, preparing: 0, ready: 0, served: 0 } });
    }
    const branchPlaceholders = branchIds.map(() => '?').join(',');
    const rawStatus = url.searchParams.get('status') || 'pending,preparing,ready,served';
    const allowedStatuses = new Set(['pending', 'preparing', 'ready', 'served', 'voided']);
    const statuses = rawStatus
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => allowedStatuses.has(s));
    const statusList = statuses.length > 0 ? statuses : ['pending', 'preparing', 'ready', 'served'];
    const placeholders = statusList.map(() => '?').join(',');
    const orderRows = await env.DB.prepare(
      `SELECT id, order_number, order_type, table_id, table_number, customer_name, customer_phone,
              status, kitchen_status, subtotal, tax_total, grand_total, ordered_at, updated_at
       FROM synced_orders
       WHERE organization_id = ? AND branch_id IN (${branchPlaceholders}) AND status != 'cancelled'
         AND COALESCE(NULLIF(LOWER(TRIM(kitchen_status)), ''), 'pending') IN (${placeholders})
       ORDER BY ordered_at DESC
       LIMIT 100`
    )
      .bind(orgId, ...branchIds, ...statusList)
      .all<Record<string, unknown>>();
    const rawOrders = orderRows.results || [];
    const itemsByOrder = new Map<string, Record<string, unknown>[]>();
    if (rawOrders.length > 0) {
      const orderIds = rawOrders.map((o) => String(o.id));
      for (let i = 0; i < orderIds.length; i += 40) {
        const chunk = orderIds.slice(i, i + 40);
        const itemPlaceholders = chunk.map(() => '?').join(',');
        const itemRows = await env.DB.prepare(
          `SELECT id, order_id, product_id, product_name, quantity, kitchen_status, special_instructions, ordered_at, updated_at
           FROM synced_order_items
           WHERE order_id IN (${itemPlaceholders})
           ORDER BY rowid ASC`
        )
          .bind(...chunk)
          .all<Record<string, unknown>>();
        for (const it of itemRows.results || []) {
          const oid = String(it.order_id);
          const list = itemsByOrder.get(oid) || [];
          const normalizedItemStatus = String(it.kitchen_status || 'pending').trim().toLowerCase() || 'pending';
          list.push({
            id: it.id,
            order_id: it.order_id,
            product_id: it.product_id,
            product_name: it.product_name,
            quantity: Number(it.quantity || 1),
            status: normalizedItemStatus,
            special_instructions: it.special_instructions ?? null,
            created_at: it.ordered_at,
            updated_at: it.updated_at,
          });
          itemsByOrder.set(oid, list);
        }
      }
      // Fallback: if any order has no synced_order_items rows, synthesize from kitchen_tickets.items_json
      const missingItemOrderIds = orderIds.filter((oid) => (itemsByOrder.get(oid) || []).length === 0);
      if (missingItemOrderIds.length > 0) {
        for (let i = 0; i < missingItemOrderIds.length; i += 40) {
          const chunk = missingItemOrderIds.slice(i, i + 40);
          const ticketPlaceholders = chunk.map(() => '?').join(',');
          const ticketRows = await env.DB.prepare(
            `SELECT id, order_id, status, items_json, created_at, updated_at
             FROM kitchen_tickets
             WHERE order_id IN (${ticketPlaceholders}) AND organization_id = ? AND COALESCE(LOWER(status), 'pending') != 'cancelled'
             ORDER BY created_at ASC, rowid ASC`
          )
            .bind(...chunk, orgId)
            .all<Record<string, unknown>>();
          for (const tk of ticketRows.results || []) {
            const oid = String(tk.order_id);
            let parsedItems: Array<Record<string, unknown>> = [];
            try {
              const raw = typeof tk.items_json === 'string' ? JSON.parse(tk.items_json) : tk.items_json;
              if (Array.isArray(raw)) parsedItems = raw;
            } catch {
              parsedItems = [];
            }
            const tkStatusRaw = String(tk.status || 'pending').trim().toLowerCase();
            if (tkStatusRaw === 'cancelled') continue;
            const tkStatus = tkStatusRaw === 'completed' ? 'served' : (tkStatusRaw || 'pending');
            const list = itemsByOrder.get(oid) || [];
            for (let idx = 0; idx < parsedItems.length; idx += 1) {
              const pi = parsedItems[idx];
              const itemStatus = String(pi.status || tkStatus).trim().toLowerCase() || 'pending';
              list.push({
                id: `${tk.id}:${idx}`,
                order_id: oid,
                product_id: String(pi.product_id || `ticket-item-${idx}`),
                product_name: String(pi.product_name || 'Item'),
                quantity: Number(pi.quantity || 1),
                status: itemStatus,
                special_instructions: (pi.instructions ?? pi.special_instructions ?? null) as string | null,
                created_at: tk.created_at,
                updated_at: tk.updated_at,
              });
            }
            itemsByOrder.set(oid, list);
          }
        }
      }
    }
    const counts: Record<string, number> = { pending: 0, preparing: 0, ready: 0, served: 0 };
    const orders = rawOrders.map((o) => {
      const ks = String(o.kitchen_status || 'pending').trim().toLowerCase() || 'pending';
      if (ks in counts) counts[ks] += 1;
      const oid = String(o.id);
      return {
        id: o.id,
        order_number: o.order_number,
        type: String(o.order_type || 'dine_in'),
        table_id: o.table_id ?? null,
        table: o.table_number ? { name: String(o.table_number) } : null,
        customer_id: null,
        customer_name: o.customer_name ?? null,
        customer_phone: o.customer_phone ?? null,
        status: ks,
        subtotal: Number(o.subtotal || 0),
        tax_amount: Number(o.tax_total || 0),
        total: Number(o.grand_total || 0),
        created_at: String(o.ordered_at || ''),
        updated_at: String(o.updated_at || ''),
        items: itemsByOrder.get(oid) || [],
      };
    });
    return Response.json({ orders, counts });
  }
  const orderItemStatusMatch = path.match(/^\/api\/order-items\/([^/]+)\/status$/);
  if (orderItemStatusMatch && (method === 'PATCH' || method === 'POST')) {
    const itemId = decodeURIComponent(orderItemStatusMatch[1]);
    const body = (await readJson(request)) || {};
    const nextStatus = String(body.status || '').trim().toLowerCase();
    const allowed = ['pending', 'preparing', 'ready', 'served', 'voided'];
    if (!allowed.includes(nextStatus)) {
      return Response.json({ error: 'Invalid status' }, { status: 400 });
    }
    const item = await env.DB.prepare(
      `SELECT i.id, i.order_id, i.kitchen_status, o.branch_id
       FROM synced_order_items i
       JOIN synced_orders o ON o.id = i.order_id
       WHERE i.id = ? AND o.organization_id = ?`
    )
      .bind(itemId, orgId)
      .first<{ id: string; order_id: string; kitchen_status: string | null; branch_id: string }>();
    if (!item) {
      const syntheticMatch = itemId.match(/^(.+):(\d+)$/);
      if (syntheticMatch) {
        const ticketId = syntheticMatch[1];
        const itemIdx = Number(syntheticMatch[2]);
        const ticket = await env.DB.prepare(
          `SELECT id, order_id, branch_id, status, items_json
           FROM kitchen_tickets
           WHERE id = ? AND organization_id = ?`
        ).bind(ticketId, orgId).first<{ id: string; order_id: string; branch_id: string; status: string; items_json: string }>();
        if (!ticket) {
          return Response.json({ error: 'Order item not found' }, { status: 404 });
        }
        const authorizedBranches = await getAuthorizedBranchIds(env.DB, orgId, memberships, ticket.branch_id);
        if (authorizedBranches.length === 0) {
          return Response.json({ error: 'Forbidden: branch access denied' }, { status: 403 });
        }
        let parsedItems: Array<Record<string, unknown>> = [];
        try {
          const raw = typeof ticket.items_json === 'string' ? JSON.parse(ticket.items_json) : ticket.items_json;
          if (Array.isArray(raw)) parsedItems = raw;
        } catch {
          parsedItems = [];
        }
        if (itemIdx < 0 || itemIdx >= parsedItems.length) {
          return Response.json({ error: 'Order item not found' }, { status: 404 });
        }
        const ticketStatusBase = String(ticket.status || 'pending').trim().toLowerCase();
        const fallbackBaseStatus = ticketStatusBase === 'completed' ? 'served' : (ticketStatusBase || 'pending');
        const currentItemStatus = String(parsedItems[itemIdx].status || fallbackBaseStatus).trim().toLowerCase() || 'pending';
        if (body.expected_status && currentItemStatus !== String(body.expected_status).trim().toLowerCase()) {
          return Response.json({ error: 'Item status changed concurrently' }, { status: 409 });
        }
        parsedItems[itemIdx] = { ...parsedItems[itemIdx], status: nextStatus };
        const ticketActiveStatuses = parsedItems
          .map((pi) => String(pi.status || fallbackBaseStatus).trim().toLowerCase() || 'pending')
          .filter((s) => s !== 'voided');
        let nextTicketStatus = 'pending';
        if (ticketActiveStatuses.length > 0) {
          if (ticketActiveStatuses.every((s) => s === 'served')) nextTicketStatus = 'completed';
          else if (ticketActiveStatuses.every((s) => s === 'ready' || s === 'served')) nextTicketStatus = 'ready';
          else if (ticketActiveStatuses.some((s) => s === 'preparing' || s === 'ready' || s === 'served')) nextTicketStatus = 'preparing';
        }
        const now = new Date().toISOString();
        await env.DB.prepare(
          `UPDATE kitchen_tickets SET items_json = ?, status = ?, updated_at = ? WHERE id = ?`
        ).bind(JSON.stringify(parsedItems), nextTicketStatus, now, ticket.id).run();

        const siblingTickets = await env.DB.prepare(
          `SELECT status FROM kitchen_tickets WHERE order_id = ? AND organization_id = ? AND COALESCE(LOWER(status), 'pending') != 'cancelled'`
        ).bind(ticket.order_id, orgId).all<{ status: string }>();
        const allTicketStatuses = (siblingTickets.results || []).map((t) => {
          const s = String(t.status || 'pending').trim().toLowerCase();
          return s === 'completed' ? 'served' : s;
        });
        let orderKitchenStatus = 'pending';
        if (allTicketStatuses.length > 0) {
          if (allTicketStatuses.every((s) => s === 'served')) orderKitchenStatus = 'served';
          else if (allTicketStatuses.every((s) => s === 'ready' || s === 'served')) orderKitchenStatus = 'ready';
          else if (allTicketStatuses.some((s) => s === 'preparing' || s === 'ready' || s === 'served')) orderKitchenStatus = 'preparing';
        }
        await env.DB.prepare(
          `UPDATE synced_orders SET kitchen_status = ?, updated_at = ? WHERE id = ?`
        ).bind(orderKitchenStatus, now, ticket.order_id).run();

        await Promise.all([
          broadcastBranchEvent(env, {
            type: 'kds.updated',
            orgId,
            branchId: ticket.branch_id,
            entityId: ticket.order_id,
            payload: { item_id: itemId, status: nextStatus, order_kitchen_status: orderKitchenStatus },
          }),
          invalidateReportCache(env, orgId),
        ]);
        return Response.json({ ok: true, id: itemId, status: nextStatus, order_kitchen_status: orderKitchenStatus });
      }
      return Response.json({ error: 'Order item not found' }, { status: 404 });
    }
    if (body.expected_status && String(item.kitchen_status || 'pending') !== String(body.expected_status)) {
      return Response.json({ error: 'Item status changed concurrently' }, { status: 409 });
    }
    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE synced_order_items SET kitchen_status = ?, updated_at = ? WHERE id = ?`
    )
      .bind(nextStatus, now, itemId)
      .run();

    const siblingRows = await env.DB.prepare(
      `SELECT kitchen_status FROM synced_order_items WHERE order_id = ?`
    )
      .bind(item.order_id)
      .all<{ kitchen_status: string | null }>();
    const activeStatuses = (siblingRows.results || [])
      .map((r) => String(r.kitchen_status || 'pending'))
      .filter((s) => s !== 'voided');
    let orderKitchenStatus = 'pending';
    if (activeStatuses.length > 0) {
      if (activeStatuses.every((s) => s === 'served')) orderKitchenStatus = 'served';
      else if (activeStatuses.every((s) => s === 'ready' || s === 'served')) orderKitchenStatus = 'ready';
      else if (activeStatuses.some((s) => s === 'preparing' || s === 'ready' || s === 'served')) orderKitchenStatus = 'preparing';
    }
    const ticketStatus = orderKitchenStatus === 'served' ? 'completed' : orderKitchenStatus;
    await env.DB.batch([
      env.DB.prepare(`UPDATE synced_orders SET kitchen_status = ?, updated_at = ? WHERE id = ?`).bind(orderKitchenStatus, now, item.order_id),
      env.DB.prepare(`UPDATE kitchen_tickets SET status = ?, updated_at = ? WHERE order_id = ?`).bind(ticketStatus, now, item.order_id),
    ]);
    await Promise.all([
      broadcastBranchEvent(env, {
        type: 'kds.updated',
        orgId,
        branchId: item.branch_id,
        entityId: item.order_id,
        payload: { item_id: itemId, status: nextStatus, order_kitchen_status: orderKitchenStatus },
      }),
      invalidateReportCache(env, orgId),
    ]);
    return Response.json({ ok: true, id: itemId, status: nextStatus, order_kitchen_status: orderKitchenStatus });
  }
  const resolveStationContext = async (requestedBranchId: string | null) => {
    const branchIds = await getAuthorizedBranchIds(env.DB, orgId, memberships, requestedBranchId || null);
    if (branchIds.length === 0) {
      return { error: Response.json({ error: 'Forbidden: branch access denied' }, { status: 403 }) };
    }
    const targetBranchId = branchIds[0];
    const row = await env.DB.prepare(
      `SELECT value FROM cloud_settings WHERE organization_id = ? AND branch_id = ? AND key = 'kitchen_stations'`
    ).bind(orgId, targetBranchId).first<{ value?: string }>();
    let stations: Array<Record<string, unknown>> = [];
    try {
      const parsed = row?.value ? JSON.parse(row.value) : null;
      if (Array.isArray(parsed) && parsed.length > 0) stations = parsed;
    } catch {
      stations = [];
    }
    if (stations.length === 0) {
      stations = [{ id: 'main', name: 'Main Kitchen', category_ids: '[]', printer_id: null, user_ids: [], is_default: 1 }];
    }
    return { targetBranchId, stations };
  };

  const validateStationCategories = async (rawCategoryIds: unknown): Promise<{ ids?: string[]; error?: Response }> => {
    if (rawCategoryIds === undefined) return {};
    if (!Array.isArray(rawCategoryIds)) {
      return { error: Response.json({ error: 'category_ids must be an array' }, { status: 400 }) };
    }
    const ids = Array.from(new Set(rawCategoryIds.map((c) => String(c).trim()).filter(Boolean)));
    if (ids.length === 0) return { ids: [] };
    const placeholders = ids.map(() => '?').join(',');
    const rows = await env.DB.prepare(
      `SELECT id FROM master_categories WHERE organization_id = ? AND id IN (${placeholders})`
    ).bind(orgId, ...ids).all<{ id: string }>();
    const found = new Set((rows.results || []).map((r) => String(r.id)));
    if (ids.some((id) => !found.has(id))) {
      return { error: Response.json({ error: 'One or more category_ids do not belong to this organization' }, { status: 400 }) };
    }
    return { ids };
  };

  const saveBranchStations = async (targetBranchId: string, stations: Array<Record<string, unknown>>, now: string) => {
    await env.DB.prepare(
      `INSERT INTO cloud_settings (organization_id, branch_id, key, value, updated_at)
       VALUES (?, ?, 'kitchen_stations', ?, ?)
       ON CONFLICT(organization_id, branch_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(orgId, targetBranchId, JSON.stringify(stations), now).run();
  };

  const canManageStations = () => {
    const role = String(claims.role || '').toLowerCase();
    return isOrgOwnerOrAdmin(memberships) || ['owner', 'super_admin', 'manager', 'branch_manager'].includes(role);
  };

  if (path === '/api/kitchen-stations' && method === 'GET') {
    const url = new URL(request.url);
    const ctxRes = await resolveStationContext(url.searchParams.get('branch_id'));
    if (ctxRes.error) return ctxRes.error;
    return Response.json({ kitchenStations: ctxRes.stations, stations: ctxRes.stations });
  }
  if (path === '/api/kitchen-stations' && method === 'POST') {
    if (!canManageStations()) {
      return Response.json({ error: 'Forbidden: manager or owner role required' }, { status: 403 });
    }
    const body = (await readJson(request)) || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return Response.json({ error: 'Station name is required' }, { status: 400 });
    }
    const url = new URL(request.url);
    const requestedBranchId = typeof body.branch_id === 'string' && body.branch_id.trim()
      ? body.branch_id.trim()
      : url.searchParams.get('branch_id');
    const ctxRes = await resolveStationContext(requestedBranchId);
    if (ctxRes.error) return ctxRes.error;
    const catCheck = await validateStationCategories(body.category_ids ?? []);
    if (catCheck.error) return catCheck.error;
    const now = new Date().toISOString();
    const newStation = {
      id: crypto.randomUUID(),
      name,
      category_ids: JSON.stringify(catCheck.ids || []),
      printer_id: typeof body.printer_id === 'string' && body.printer_id.trim() ? body.printer_id.trim() : null,
      user_ids: [] as string[],
      is_default: 0,
      created_at: now,
      updated_at: now,
    };
    ctxRes.stations.push(newStation);
    await saveBranchStations(ctxRes.targetBranchId, ctxRes.stations, now);
    return Response.json({ kitchenStation: newStation }, { status: 201 });
  }
  const stationUsersMatch = path.match(/^\/api\/kitchen-stations\/([^/]+)\/users$/);
  if (stationUsersMatch && method === 'PUT') {
    const stationId = decodeURIComponent(stationUsersMatch[1]);
    if (!canManageStations()) {
      return Response.json({ error: 'Forbidden: manager or owner role required' }, { status: 403 });
    }
    const body = (await readJson(request)) || {};
    const url = new URL(request.url);
    const requestedBranchId = typeof body.branch_id === 'string' && body.branch_id.trim()
      ? body.branch_id.trim()
      : url.searchParams.get('branch_id');
    const ctxRes = await resolveStationContext(requestedBranchId);
    if (ctxRes.error) return ctxRes.error;
    const idx = ctxRes.stations.findIndex((s) => String(s.id) === stationId);
    if (idx === -1) {
      return Response.json({ error: 'Kitchen station not found' }, { status: 404 });
    }
    const rawUserIds = Array.isArray(body.user_ids)
      ? Array.from(new Set(body.user_ids.map((u: unknown) => String(u).trim()).filter(Boolean)))
      : [];
    const validUsers: Array<Record<string, unknown>> = [];
    if (rawUserIds.length > 0) {
      const placeholders = rawUserIds.map(() => '?').join(',');
      const userRows = await env.DB.prepare(
        `SELECT id, name, email, role FROM cloud_users WHERE organization_id = ? AND id IN (${placeholders})`
      ).bind(orgId, ...rawUserIds).all<Record<string, unknown>>();
      validUsers.push(...(userRows.results || []));
      if (validUsers.length !== rawUserIds.length) {
        return Response.json({ error: 'One or more user_ids do not belong to this organization' }, { status: 400 });
      }
    }
    const now = new Date().toISOString();
    ctxRes.stations[idx] = { ...ctxRes.stations[idx], user_ids: validUsers.map((u) => String(u.id)), updated_at: now };
    await saveBranchStations(ctxRes.targetBranchId, ctxRes.stations, now);
    return Response.json({ ok: true, users: validUsers });
  }
  const stationDetailMatch = path.match(/^\/api\/kitchen-stations\/([^/]+)$/);
  if (stationDetailMatch) {
    const stationId = decodeURIComponent(stationDetailMatch[1]);
    const url = new URL(request.url);
    const body = method === 'PUT' ? ((await readJson(request)) || {}) : null;
    const requestedBranchId = (body && typeof body.branch_id === 'string' && body.branch_id.trim())
      ? body.branch_id.trim()
      : url.searchParams.get('branch_id');
    const ctxRes = await resolveStationContext(requestedBranchId);
    if (ctxRes.error) return ctxRes.error;
    const idx = ctxRes.stations.findIndex((s) => String(s.id) === stationId);
    if (idx === -1) {
      return Response.json({ error: 'Kitchen station not found' }, { status: 404 });
    }
    if (method === 'GET') {
      const station = ctxRes.stations[idx];
      const userIds = Array.isArray(station.user_ids) ? station.user_ids.map(String) : [];
      let users: Array<Record<string, unknown>> = [];
      if (userIds.length > 0) {
        const placeholders = userIds.map(() => '?').join(',');
        const userRows = await env.DB.prepare(
          `SELECT id, name, email, role FROM cloud_users WHERE organization_id = ? AND id IN (${placeholders})`
        ).bind(orgId, ...userIds).all<Record<string, unknown>>();
        users = userRows.results || [];
      }
      return Response.json({ kitchenStation: { ...station, users } });
    }
    if (!canManageStations()) {
      return Response.json({ error: 'Forbidden: manager or owner role required' }, { status: 403 });
    }
    const now = new Date().toISOString();
    if (method === 'PUT') {
      const name = typeof body.name === 'string' ? body.name.trim() : String(ctxRes.stations[idx].name || '');
      if (!name) {
        return Response.json({ error: 'Station name is required' }, { status: 400 });
      }
      const catCheck = await validateStationCategories(body.category_ids);
      if (catCheck.error) return catCheck.error;
      const categoryIds = catCheck.ids !== undefined
        ? JSON.stringify(catCheck.ids)
        : ctxRes.stations[idx].category_ids;
      const printerId = body.printer_id !== undefined
        ? (typeof body.printer_id === 'string' && body.printer_id.trim() ? body.printer_id.trim() : null)
        : ctxRes.stations[idx].printer_id;
      ctxRes.stations[idx] = { ...ctxRes.stations[idx], name, category_ids: categoryIds, printer_id: printerId, updated_at: now };
      await saveBranchStations(ctxRes.targetBranchId, ctxRes.stations, now);
      return Response.json({ kitchenStation: ctxRes.stations[idx] });
    }
    if (method === 'DELETE') {
      if (stationId === 'main' || ctxRes.stations[idx].is_default === 1) {
        return Response.json({ error: 'Cannot delete the default kitchen station' }, { status: 400 });
      }
      ctxRes.stations.splice(idx, 1);
      await saveBranchStations(ctxRes.targetBranchId, ctxRes.stations, now);
      return Response.json({ ok: true });
    }
  }
  if (path === '/api/customers/alerts') {
    return Response.json({ alerts: [] });
  }
  if (path === '/api/tables/positions' && (method === 'PUT' || method === 'POST')) {
    return Response.json({ ok: true });
  }
  if (path === '/api/cash-closures/sessions/current') {
    return Response.json({ session: null });
  }
  if (path === '/api/cash-closures/sessions/open' && method === 'POST') {
    return Response.json({ ok: true, session: { id: crypto.randomUUID(), status: 'open', opened_at: new Date().toISOString() } });
  }
  if (path === '/api/cash-closures/movements') {
    return Response.json({ movements: [] });
  }
  if (path === '/api/delivery/orders') {
    const rows = await env.DB.prepare(
      `SELECT * FROM synced_orders WHERE organization_id = ? AND order_type = 'delivery' ORDER BY ordered_at DESC LIMIT 50`
    )
      .bind(orgId)
      .all();
    return Response.json({ orders: rows.results || [] });
  }
  if (path === '/api/delivery/drivers') {
    const rows = await env.DB.prepare(
      `SELECT id, name, email, role FROM cloud_users WHERE organization_id = ? AND status = 'active' AND role IN ('driver', 'delivery', 'staff')`
    )
      .bind(orgId)
      .all();
    return Response.json({ drivers: rows.results || [] });
  }
  if (path === '/api/delivery/assign' && method === 'POST') {
    return Response.json({ ok: true });
  }
  if (path === '/api/staff/time-entries') {
    return Response.json({ entries: [] });
  }
  const orderStatusPatchMatch = path.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (orderStatusPatchMatch && (method === 'PATCH' || method === 'POST')) {
    const orderId = decodeURIComponent(orderStatusPatchMatch[1]);
    const body = await readJson(request.clone());
    const nextStatus = String(body?.status || '').trim().toLowerCase();
    if (!nextStatus) {
      return Response.json({ error: 'status is required' }, { status: 400 });
    }
    if (method === 'PATCH' && (nextStatus === 'completed' || nextStatus === 'cancelled' || nextStatus === 'active')) {
      return null;
    }
    const existingOrder = await env.DB.prepare(
      `SELECT branch_id FROM synced_orders WHERE id = ? AND organization_id = ?`
    ).bind(orderId, orgId).first<{ branch_id: string }>();
    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE synced_orders
       SET status = ?,
           completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, ?) ELSE completed_at END,
           updated_at = ?
       WHERE id = ? AND organization_id = ?`
    )
      .bind(nextStatus, nextStatus, now, now, orderId, orgId)
      .run();
    if (existingOrder?.branch_id) {
      await broadcastBranchEvent(env, {
        type: 'order.updated',
        orgId,
        branchId: existingOrder.branch_id,
        entityId: orderId,
        payload: { status: nextStatus },
      });
    }
    return Response.json({ ok: true, id: orderId, status: nextStatus });
  }

  if (path === '/api/aggregators/orders' && method === 'GET') {
    const url = new URL(request.url);
    const filterDate = url.searchParams.get('date') || '';
    const filterPlatform = (url.searchParams.get('platform') || '').toLowerCase();
    const filterStatus = (url.searchParams.get('status') || '').toLowerCase();

    const metaMap = await getJsonSetting<Record<string, any>>(env, orgId, 'aggregator_order_meta', {});
    const rows = await env.DB.prepare(
      `SELECT * FROM synced_orders WHERE organization_id = ? AND order_type = 'online' ORDER BY ordered_at DESC LIMIT 100`
    )
      .bind(orgId)
      .all<any>();

    const orderRows = rows.results || [];
    const itemsByOrder = new Map<string, any[]>();
    if (orderRows.length > 0) {
      const orderIds = orderRows.map((o: any) => o.id);
      const placeholders = orderIds.map(() => '?').join(',');
      const itemsRes = await env.DB.prepare(
        `SELECT id, order_id, product_id, product_name, quantity, unit_price, subtotal, tax_amount, discount_amount, special_instructions, kitchen_status
         FROM synced_order_items WHERE order_id IN (${placeholders})`
      )
        .bind(...orderIds)
        .all<any>();
      for (const item of (itemsRes.results || [])) {
        const oid = String(item.order_id);
        if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
        itemsByOrder.get(oid)!.push(item);
      }
    }

    const allOrders = orderRows.map((ord: any) => {
        const meta = metaMap[ord.id] || {};
        const platform = (meta.online_platform || ord.online_platform || 'direct').toLowerCase();
        return {
          id: ord.id,
          tenant_id: orgId,
          order_number: ord.order_number,
          external_order_id: meta.external_order_id || ord.external_order_id || ord.order_number,
          online_platform: platform,
          type: 'online',
          status: ord.status === 'active' ? 'pending' : (ord.status || 'pending'),
          subtotal: Number(ord.subtotal || 0),
          tax_amount: Number(ord.tax_total || 0),
          discount_amount: Number(ord.discount_total || 0),
          total: Number(ord.grand_total || ord.subtotal || 0),
          customer_name: ord.customer_name || meta.customer_name || 'Online Guest',
          customer_phone: ord.customer_phone || meta.customer_phone || '',
          delivery_address: meta.delivery_address || '',
          rider_name: meta.rider_name || '',
          rider_phone: meta.rider_phone || '',
          rider_status: meta.rider_status || undefined,
          prep_time_minutes: meta.prep_time_minutes || 15,
          created_at: ord.ordered_at || ord.created_at,
          items: (itemsByOrder.get(String(ord.id)) || []).map((it: any) => ({
            id: it.id,
            product_name: it.product_name,
            quantity: Number(it.quantity || 1),
            unit_price: Number(it.unit_price || 0),
            total_price: Number(it.subtotal || 0),
            special_instructions: it.special_instructions || undefined,
            status: it.kitchen_status || 'pending',
          })),
        };
      });

    const orgRow = await env.DB.prepare(`SELECT timezone FROM organizations WHERE id = ?`).bind(orgId).first<{ timezone?: string }>();
    const orgTz = orgRow?.timezone || 'Asia/Kolkata';
    const formatLocalDate = (iso: string) => {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: orgTz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
      } catch {
        return String(iso || '').slice(0, 10);
      }
    };

    const dateFiltered = filterDate
      ? allOrders.filter((o) => formatLocalDate(o.created_at) === filterDate)
      : allOrders;

    const platformBreakdown: Record<string, { count: number; revenue: number }> = {};
    for (const o of dateFiltered) {
      const p = o.online_platform || 'direct';
      if (!platformBreakdown[p]) platformBreakdown[p] = { count: 0, revenue: 0 };
      platformBreakdown[p].count += 1;
      if (o.status !== 'cancelled') platformBreakdown[p].revenue += o.total;
    }

    const stats = {
      total_orders: dateFiltered.length,
      total_revenue: dateFiltered.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0),
      zomato_orders: platformBreakdown.zomato?.count || 0,
      zomato_revenue: platformBreakdown.zomato?.revenue || 0,
      swiggy_orders: platformBreakdown.swiggy?.count || 0,
      swiggy_revenue: platformBreakdown.swiggy?.revenue || 0,
      active_orders: dateFiltered.filter((o) => ['pending', 'preparing', 'ready'].includes(o.status)).length,
      dispatched_orders: dateFiltered.filter((o) => o.status === 'completed' || o.rider_status === 'dispatched' || o.rider_status === 'delivered').length,
      platform_breakdown: platformBreakdown,
    };

    const filtered = dateFiltered.filter((o) => {
      if (filterPlatform && o.online_platform !== filterPlatform) return false;
      if (filterStatus === 'active' && !['pending', 'preparing', 'ready'].includes(o.status)) return false;
      if (filterStatus && filterStatus !== 'active' && o.status !== filterStatus) return false;
      return true;
    });

    return Response.json({ orders: filtered, stats });
  }

  const aggDispatchMatch = path.match(/^\/api\/aggregators\/orders\/([^/]+)\/dispatch$/);
  if (aggDispatchMatch && method === 'POST') {
    const orderId = decodeURIComponent(aggDispatchMatch[1]);
    const body = await readJson(request);
    const riderStatus = String(body?.rider_status || 'dispatched');
    const metaMap = await getJsonSetting<Record<string, any>>(env, orgId, 'aggregator_order_meta', {});
    metaMap[orderId] = {
      ...(metaMap[orderId] || {}),
      rider_status: riderStatus,
      rider_name: body?.rider_name || metaMap[orderId]?.rider_name || 'Delivery Partner',
      rider_phone: body?.rider_phone || metaMap[orderId]?.rider_phone || '+91 98765 00001',
    };
    await setSetting(env, orgId, 'aggregator_order_meta', metaMap);
    if (riderStatus === 'dispatched' || riderStatus === 'delivered') {
      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE synced_orders SET status = 'completed', completed_at = COALESCE(completed_at, ?), updated_at = ? WHERE id = ? AND organization_id = ?`
      )
        .bind(now, now, orderId, orgId)
        .run();
    }
    return Response.json({ ok: true, id: orderId, rider_status: riderStatus });
  }

  if (path === '/api/aggregators/webhook-config') {
    const url = new URL(request.url);
    let secret = await getSetting(env, orgId, 'aggregator_webhook_secret', '');
    if (method === 'POST' || !secret) {
      secret = `whsec_${crypto.randomUUID().replace(/-/g, '')}`;
      await setSetting(env, orgId, 'aggregator_webhook_secret', secret, '');
    }
    const logs = await getJsonSetting<any[]>(env, orgId, 'aggregator_webhook_logs', []);
    return Response.json({
      webhook_url: `${url.origin}/api/aggregators/webhook`,
      org_id: orgId,
      secret,
      platforms: ['zomato', 'swiggy', 'ownly', 'toing', 'magicpin', 'ondc', 'eatsure', 'ubereats'],
      logs,
    });
  }

  if (path === '/api/aggregators/mappings') {
    const mappings = await getJsonSetting<any[]>(env, orgId, 'aggregator_mappings', []);
    if (method === 'GET') {
      return Response.json({ mappings });
    }
    if (method === 'POST') {
      const body = await readJson(request);
      const prod = body?.product_id
        ? await env.DB.prepare(`SELECT name FROM master_products WHERE id = ? AND organization_id = ?`).bind(String(body.product_id), orgId).first<{ name: string }>()
        : null;
      const entry = {
        id: crypto.randomUUID(),
        platform: String(body?.platform || 'swiggy').toLowerCase(),
        external_item_id: String(body?.external_item_id || '').trim(),
        external_item_name: body?.external_item_name ? String(body.external_item_name).trim() : null,
        product_id: String(body?.product_id || ''),
        local_product_name: prod?.name || 'Mapped Product',
        created_at: new Date().toISOString(),
      };
      const updated = [entry, ...mappings.filter((m) => !(m.platform === entry.platform && m.external_item_id === entry.external_item_id))];
      await setSetting(env, orgId, 'aggregator_mappings', updated);
      return Response.json({ ok: true, mapping: entry, mappings: updated });
    }
  }

  const aggMappingDelMatch = path.match(/^\/api\/aggregators\/mappings\/([^/]+)$/);
  if (aggMappingDelMatch && method === 'DELETE') {
    const mappingId = decodeURIComponent(aggMappingDelMatch[1]);
    const mappings = await getJsonSetting<any[]>(env, orgId, 'aggregator_mappings', []);
    const updated = mappings.filter((m) => String(m.id) !== mappingId);
    await setSetting(env, orgId, 'aggregator_mappings', updated);
    return Response.json({ ok: true, mappings: updated });
  }
  if (path === '/api/combos' || path === '/api/gift-cards' || path === '/api/house-accounts' || path === '/api/pricing/schedules') {
    return Response.json({ items: [], combos: [], giftCards: [], accounts: [], schedules: [] });
  }
  if (path === '/api/more-apps' || path.startsWith('/api/more-apps/')) {
    return Response.json({ apps: [], enabled: false });
  }
  if (path === '/api/audit-logs' || path.startsWith('/api/audit-log/')) {
    return Response.json({ logs: [], anomalies: [], valid: true });
  }
  if (
    path.startsWith('/api/db-tools/') ||
    path.startsWith('/api/db/') ||
    path.startsWith('/api/s3/') ||
    path.startsWith('/api/mongodb/') ||
    path === '/api/system/sync-outbox'
  ) {
    return Response.json({
      ok: true,
      mode: 'cloud',
      healthy: true,
      connected: false,
      backups: [],
      outbox: [],
      pendingCount: 0,
      hasPin: false,
      issues: [],
    });
  }
  if (path.startsWith('/api/mobile/')) {
    return Response.json({ ok: true, devices: [], code: null });
  }
  if (path.startsWith('/api/support-ticket')) {
    return Response.json({ ok: true, diagnostics: { mode: 'cloud', organizationId: orgId, userId }, profile: { email: claims.email } });
  }

  // ── 9. Vendors Purchases & Product Loyalty/URL Parity ────────────────────────
  if (path === '/api/vendors/purchases') {
    if (method === 'GET') {
      const rows = await env.DB.prepare(
        `SELECT * FROM purchase_orders WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100`
      )
        .bind(orgId)
        .all()
        .catch(() => ({ results: [] }));
      return Response.json({ purchases: rows.results || [] });
    }
    if (method === 'POST') {
      const body = await readJson(request);
      const id = crypto.randomUUID();
      const poNumber = body.po_number || `PO-${Date.now().toString().slice(-6)}`;
      await env.DB.prepare(
        `INSERT INTO purchase_orders (id, organization_id, branch_id, vendor_id, po_number, status, total_amount, notes, created_by)
         VALUES (?, ?, ?, ?, ?, 'ordered', ?, ?, ?)`
      )
        .bind(
          id,
          orgId,
          branchId || '',
          body.vendor_id || '',
          poNumber,
          Number(body.total_amount || 0),
          body.notes || null,
          userId || null
        )
        .run()
        .catch(() => null);
      return Response.json({ ok: true, id, po_number: poNumber });
    }
  }

  const purchaseReceiveMatch = path.match(/^\/api\/vendors\/purchases\/([^/]+)\/receive$/);
  if (purchaseReceiveMatch && method === 'POST') {
    const poId = decodeURIComponent(purchaseReceiveMatch[1]);
    await env.DB.prepare(
      `UPDATE purchase_orders SET status = 'received', received_at = datetime('now') WHERE id = ? AND organization_id = ?`
    )
      .bind(poId, orgId)
      .run()
      .catch(() => null);
    return Response.json({ ok: true });
  }

  if (path === '/api/products/loyalty/global-rate-candidates' && method === 'GET') {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS count FROM master_products WHERE organization_id = ? AND is_active = 1`)
      .bind(orgId)
      .first<{ count: number }>()
      .catch(() => ({ count: 0 }));
    return Response.json({ count: Number(row?.count || 0) });
  }

  if (path === '/api/products/loyalty/apply-global-rate' && method === 'POST') {
    const body = await readJson(request);
    await setSetting(env, orgId, 'global_cashback_percent', String(body.cashback_percent ?? body.rate ?? 0));
    return Response.json({ ok: true, updated: 0 });
  }

  if (path === '/api/products/fetch-url' && method === 'POST') {
    const body = await readJson(request);
    return Response.json({ ok: true, url: body.url || '' });
  }

  // ── 10. Bills Parity (/api/bills/generate, /api/bills/:id, /api/bills/:id/payments) ──
  const buildCloudBill = async (orderId: string) => {
    const order = await env.DB.prepare(
      `SELECT * FROM synced_orders WHERE id = ? AND organization_id = ?`
    )
      .bind(orderId, orgId)
      .first<any>();
    if (!order) return null;

    const itemRows = await env.DB.prepare(
      `SELECT * FROM synced_order_items WHERE order_id = ? ORDER BY rowid ASC`
    )
      .bind(orderId)
      .all<any>();
    const paymentRows = await env.DB.prepare(
      `SELECT * FROM customer_payments WHERE order_id = ? AND status IN ('completed', 'refunded') ORDER BY created_at ASC`
    )
      .bind(orderId)
      .all<any>();

    const paymentsList = (paymentRows.results || []).map((p) => ({
      method: String(p.payment_method || 'cash'),
      amount: Number(p.amount || 0),
      timestamp: String(p.created_at || order.ordered_at || new Date().toISOString()),
    }));
    const paidAmount = paymentsList.reduce((sum, p) => sum + p.amount, 0);
    const total = Number(order.grand_total || 0);
    const balance = Math.max(0, Number((total - paidAmount).toFixed(2)));
    const paymentStatus = balance <= 0.005 && total > 0 ? 'paid' : (paidAmount > 0 ? 'partial' : 'unpaid');
    const items = (itemRows.results || []).map((it) => {
      const qty = Number(it.quantity || 1);
      const unitPrice = Number(it.unit_price || 0);
      const lineTotal = Number(it.subtotal || it.total || (unitPrice * qty));
      return {
        id: it.id,
        order_id: order.id,
        product_id: it.product_id,
        product_name: it.product_name,
        quantity: qty,
        unit_price: unitPrice,
        subtotal: lineTotal,
        total: lineTotal,
        tax_amount: Number(it.tax_amount || 0),
        status: it.status || 'pending',
        addons: (() => {
          try { return it.modifiers_json ? JSON.parse(it.modifiers_json) : []; } catch { return []; }
        })(),
        special_instructions: it.special_instructions || null,
      };
    });

    const orderNum = String(order.order_number || order.id);
    const billNumber = `BILL-${orderNum.replace(/^ORD-/i, '')}`;
    return {
      id: order.id,
      bill_number: billNumber,
      order_id: order.id,
      customer_id: order.customer_id || null,
      cashier_name: order.created_by_name || claims.name || null,
      subtotal: Number(order.subtotal || 0),
      tax_amount: Number(order.tax_total || 0),
      discount_amount: Number(order.discount_total || 0),
      service_charge: 0,
      delivery_charge: 0,
      round_off: 0,
      total,
      paid_amount: paidAmount,
      balance,
      payment_status: paymentStatus,
      payment_details: paymentsList.length > 0 ? paymentsList : null,
      created_at: order.ordered_at || order.created_at || new Date().toISOString(),
      order: {
        ...order,
        type: order.order_type || 'dine_in',
        created_by_name: order.created_by_name || claims.name || null,
        created_at: order.ordered_at || order.created_at || new Date().toISOString(),
        items,
        table: order.table_number ? { name: order.table_number } : null,
        customer: order.customer_name ? { name: order.customer_name, phone: order.customer_phone || '' } : null,
      },
    };
  };

  if (path === '/api/bills/generate' && method === 'POST') {
    const body = await readJson(request);
    const orderId = String(body.order_id || '').trim();
    if (!orderId) {
      return Response.json({ error: 'order_id is required' }, { status: 400 });
    }
    const bill = await buildCloudBill(orderId);
    if (!bill) {
      return Response.json({ error: 'Order not found' }, { status: 404 });
    }
    return Response.json({ bill });
  }

  const billPayMatch = path.match(/^\/api\/bills\/([^/]+)\/payments$/);
  if (billPayMatch && method === 'POST') {
    const orderId = decodeURIComponent(billPayMatch[1]);
    const body = await readJson(request);
    const existing = await buildCloudBill(orderId);
    if (!existing) {
      return Response.json({ error: 'Bill not found' }, { status: 404 });
    }
    const payments = Array.isArray(body.payments) ? body.payments : [];
    const now = new Date().toISOString();
    for (const p of payments) {
      const amount = Number(p?.amount || 0);
      if (amount <= 0) continue;
      await env.DB.prepare(
        `INSERT INTO customer_payments (id, organization_id, branch_id, order_id, amount, payment_method, status, cashier_user_id, cashier_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?)`
      )
        .bind(
          crypto.randomUUID(),
          orgId,
          existing.order.branch_id || branchId || '',
          orderId,
          amount,
          String(p?.method || 'cash').toLowerCase(),
          userId || null,
          claims.name || null,
          now,
          now
        )
        .run();
    }
    const updated = await buildCloudBill(orderId);
    if (updated && updated.payment_status === 'paid') {
      await env.DB.prepare(
        `UPDATE synced_orders SET payment_status = 'paid', status = 'completed', completed_at = ? WHERE id = ? AND organization_id = ?`
      )
        .bind(now, orderId, orgId)
        .run();
    }
    return Response.json({ bill: updated || existing });
  }

  const billUpiQrMatch = path.match(/^\/api\/bills\/([^/]+)\/upi-qr$/);
  if (billUpiQrMatch && method === 'GET') {
    const orderId = decodeURIComponent(billUpiQrMatch[1]);
    const bill = await buildCloudBill(orderId);
    if (!bill) {
      return Response.json({ error: 'Bill not found' }, { status: 404 });
    }
    const orgRow = await env.DB.prepare(`SELECT name FROM organizations WHERE id = ?`)
      .bind(orgId)
      .first<{ name: string | null }>()
      .catch(() => null);
    const businessName = (await getSetting(env, orgId, 'business_name', branchId)) || orgRow?.name || 'Order It Up';
    const rawVpa = (await getSetting(env, orgId, 'upi_id', branchId))
      || (await getSetting(env, orgId, 'upi_vpa', branchId))
      || '';
    const vpa = rawVpa.trim();
    const cleanMerchantName = businessName.replace(/[^a-zA-Z0-9 ]/g, '').trim() || 'Restaurant';
    const amount = Number(bill.total || 0).toFixed(2);
    const upiUri = vpa
      ? `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(cleanMerchantName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`Bill ${bill.bill_number}`)}&tr=${encodeURIComponent(bill.bill_number)}`
      : null;
    return Response.json({
      ok: true,
      bill_id: bill.id,
      bill_number: bill.bill_number,
      amount: Number(amount),
      merchant_name: businessName,
      vpa: vpa || null,
      vpa_valid: Boolean(vpa && vpa.includes('@')),
      upi_uri: upiUri,
    });
  }

  const billGetMatch = path.match(/^\/api\/bills\/([^/]+)$/);
  if (billGetMatch && method === 'GET') {
    const orderId = decodeURIComponent(billGetMatch[1]);
    const bill = await buildCloudBill(orderId);
    if (!bill) {
      return Response.json({ error: 'Bill not found' }, { status: 404 });
    }
    return Response.json({ bill });
  }

  return null;
}

/** Public webhook receiver for live food-delivery aggregator orders (Swiggy, Zomato, Ownly, Toing, Magicpin, ONDC Beckn, EatSure, Uber Eats). */
export async function handleAggregatorWebhook(
  request: Request,
  env: Env,
  path: string
): Promise<Response> {
  const appendWebhookLog = async (orgId: string, entry: Record<string, any>) => {
    if (!orgId) return;
    try {
      const existing = await getJsonSetting<any[]>(env, orgId, 'aggregator_webhook_logs', []);
      await setSetting(env, orgId, 'aggregator_webhook_logs', [entry, ...existing].slice(0, 20), '');
    } catch {}
  };

  try {
    const url = new URL(request.url);
    const body = await readJson(request);
    const pathMatch = path.match(/^\/api\/aggregators\/webhook\/([^/]+)$/);
    const rawPlatform = String(pathMatch ? decodeURIComponent(pathMatch[1]) : (body?.platform || 'direct')).toLowerCase().trim();
    const ALLOWED = new Set(['zomato', 'swiggy', 'ownly', 'toing', 'magicpin', 'ondc', 'eatsure', 'ubereats', 'direct']);
    const platform = ALLOWED.has(rawPlatform) ? rawPlatform : 'direct';

    const orgId = String(request.headers.get('x-org-id') || url.searchParams.get('org_id') || body?.organization_id || '').trim();
    const authHeader = request.headers.get('authorization') || '';
    const bearerSecret = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const providedSecret = String(
      request.headers.get('x-webhook-secret')
      || request.headers.get('x-api-key')
      || bearerSecret
      || url.searchParams.get('secret')
      || body?.secret
      || ''
    ).trim();

    if (!orgId || !providedSecret) {
      return Response.json({ error: 'x-org-id and x-webhook-secret (or x-api-key / Bearer) are required' }, { status: 401 });
    }

    const expectedSecret = await getSetting(env, orgId, 'aggregator_webhook_secret', '');
    if (!expectedSecret || providedSecret !== expectedSecret) {
      await appendWebhookLog(orgId, { id: crypto.randomUUID(), platform, status: 'rejected_401', timestamp: new Date().toISOString(), error: 'Invalid webhook secret' });
      return Response.json({ error: 'Invalid webhook secret' }, { status: 401 });
    }

    // Normalize ONDC Beckn (message.order) OR standard/aggregator payloads (order / flat)
    const becknOrder = body?.message?.order;
    const nestedOrder = body?.order && typeof body.order === 'object' ? body.order : null;
    const rawItems: any[] = Array.isArray(becknOrder?.items)
      ? becknOrder.items
      : (Array.isArray(body?.items)
        ? body.items
        : (Array.isArray(body?.order_items)
          ? body.order_items
          : (Array.isArray(nestedOrder?.items) ? nestedOrder.items : [])));

    if (rawItems.length === 0) {
      await appendWebhookLog(orgId, { id: crypto.randomUUID(), platform, status: 'rejected_400', timestamp: new Date().toISOString(), error: 'items array is required' });
      return Response.json({ error: 'items array is required' }, { status: 400 });
    }

    const externalOrderIdRaw = becknOrder?.id
      ?? body?.external_order_id
      ?? body?.order_id
      ?? nestedOrder?.id
      ?? '';
    const metaMap = await getJsonSetting<Record<string, any>>(env, orgId, 'aggregator_order_meta', {});

    if (externalOrderIdRaw) {
      const extStr = String(externalOrderIdRaw).trim();
      const duplicateEntry = Object.entries(metaMap).find(([, m]) => m?.online_platform === platform && m?.external_order_id === extStr);
      if (duplicateEntry) {
        const [existingOrderId] = duplicateEntry;
        const existingOrd = await env.DB.prepare(`SELECT * FROM synced_orders WHERE id = ? AND organization_id = ?`).bind(existingOrderId, orgId).first<any>();
        if (existingOrd) {
          await appendWebhookLog(orgId, { id: crypto.randomUUID(), platform, external_order_id: extStr, order_number: existingOrd.order_number, status: 'deduplicated_200', timestamp: new Date().toISOString() });
          return Response.json({ ok: true, deduplicated: true, order: existingOrd });
        }
      }
    }

    const targetBranch = await env.DB.prepare(
      `SELECT id, restaurant_id FROM branches WHERE organization_id = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1`
    )
      .bind(orgId)
      .first<{ id: string; restaurant_id: string | null }>();
    if (!targetBranch?.id) {
      return Response.json({ error: 'No active branch found for organization' }, { status: 400 });
    }

    const mappings = await getJsonSetting<any[]>(env, orgId, 'aggregator_mappings', []);
    const resolvedItems: Array<{ product_id: string | null; product_name: string; quantity: number; unit_price: number; special_instructions: string | null }> = [];
    for (const raw of rawItems) {
      const extId = String(raw?.external_item_id ?? raw?.item_id ?? raw?.id ?? '').trim();
      const mapped = extId ? mappings.find((m) => m.platform === platform && m.external_item_id === extId) : null;
      const prodId = mapped?.product_id || (raw?.product_id ? String(raw.product_id) : null);
      const prod = prodId
        ? await env.DB.prepare(`SELECT id, name, base_price FROM master_products WHERE id = ? AND organization_id = ?`).bind(prodId, orgId).first<{ id: string; name: string; base_price: number }>()
        : null;
      const qty = Math.max(1, Number(raw?.quantity?.count ?? raw?.quantity ?? raw?.qty ?? 1));
      const unitPrice = Number(raw?.unit_price ?? raw?.price?.value ?? raw?.price ?? raw?.rate ?? prod?.base_price ?? 0);
      resolvedItems.push({
        product_id: prod?.id || null,
        product_name: prod?.name || String(raw?.descriptor?.name || raw?.name || raw?.product_name || raw?.item_name || raw?.title || 'Online Item'),
        quantity: qty,
        unit_price: unitPrice,
        special_instructions: (raw?.special_instructions || raw?.notes || raw?.instructions)
          ? String(raw?.special_instructions || raw?.notes || raw?.instructions)
          : null,
      });
    }

    const subtotal = resolvedItems.reduce((s, it) => s + it.unit_price * it.quantity, 0);
    const taxTotal = Number(body?.tax_amount ?? body?.tax ?? 0);
    const discountTotal = Number(body?.discount_amount ?? body?.discount ?? 0);
    const becknTotal = becknOrder?.quote?.price?.value ? Number(becknOrder.quote.price.value) : undefined;
    const grandTotal = Number(body?.total ?? becknTotal ?? Math.max(0, subtotal + taxTotal - discountTotal));
    const now = new Date().toISOString();
    const orderId = crypto.randomUUID();
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
    const externalOrderId = externalOrderIdRaw ? String(externalOrderIdRaw).trim() : orderNumber;

    const becknFulfillment = Array.isArray(becknOrder?.fulfillments) ? becknOrder.fulfillments[0] : null;
    const customerName = body?.customer_name || body?.customer?.name || becknOrder?.billing?.name || becknFulfillment?.end?.person?.name || null;
    const customerPhone = body?.customer_phone || body?.customer?.phone || becknOrder?.billing?.phone || becknFulfillment?.end?.contact?.phone || null;
    const deliveryAddrObj = becknFulfillment?.end?.location?.address;
    const becknAddr = deliveryAddrObj
      ? [deliveryAddrObj.door, deliveryAddrObj.building, deliveryAddrObj.street, deliveryAddrObj.locality, deliveryAddrObj.city].filter(Boolean).join(', ')
      : '';
    const deliveryAddress = body?.delivery_address || body?.customer?.address || becknAddr || '';
    const riderName = body?.rider_name || body?.rider?.name || becknFulfillment?.agent?.name || '';
    const riderPhone = body?.rider_phone || body?.rider?.phone || becknFulfillment?.agent?.phone || '';

    const stmts: any[] = [
      env.DB.prepare(
        `INSERT INTO synced_orders (
          id, organization_id, restaurant_id, branch_id, order_number, order_type,
          status, kitchen_status, payment_status, subtotal, tax_total, discount_total, grand_total,
          payment_method, customer_name, customer_phone, created_by_name,
          version, ordered_at, synced_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'online', 'pending', 'pending', 'paid', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).bind(
        orderId,
        orgId,
        targetBranch.restaurant_id ?? null,
        targetBranch.id,
        orderNumber,
        subtotal,
        taxTotal,
        discountTotal,
        grandTotal,
        String(body?.payment_method || 'upi'),
        customerName ? String(customerName) : null,
        customerPhone ? String(customerPhone) : null,
        platform.toUpperCase(),
        now,
        now,
        now
      ),
    ];

    for (const it of resolvedItems) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO synced_order_items (
            id, order_id, branch_id, restaurant_id, product_id, product_name,
            quantity, unit_price, subtotal, tax_amount, discount_amount, special_instructions, kitchen_status, version, ordered_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'pending', 1, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          orderId,
          targetBranch.id,
          targetBranch.restaurant_id ?? null,
          it.product_id,
          it.product_name,
          it.quantity,
          it.unit_price,
          it.unit_price * it.quantity,
          it.special_instructions,
          now,
          now
        )
      );
    }

    const ticketId = crypto.randomUUID();
    const ticketItems = resolvedItems.map((it) => ({
      product_name: it.product_name,
      quantity: it.quantity,
      special_instructions: it.special_instructions,
    }));
    stmts.push(
      env.DB.prepare(
        `INSERT INTO kitchen_tickets (
          id, organization_id, restaurant_id, branch_id, order_id, ticket_number,
          station, status, items_json, notes, prep_time_minutes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'main_kitchen', 'pending', ?, ?, ?, ?, ?)`
      ).bind(
        ticketId,
        orgId,
        targetBranch.restaurant_id ?? null,
        targetBranch.id,
        orderId,
        `KOT-${orderNumber.replace(/^ORD-/, '')}`,
        JSON.stringify(ticketItems),
        `${platform.toUpperCase()} #${externalOrderId}`,
        Number(body?.prep_time_minutes || 15),
        now,
        now
      )
    );

    await env.DB.batch(stmts);

    metaMap[orderId] = {
      online_platform: platform,
      external_order_id: externalOrderId,
      delivery_address: deliveryAddress ? String(deliveryAddress) : '',
      rider_name: riderName ? String(riderName) : '',
      rider_phone: riderPhone ? String(riderPhone) : '',
      rider_status: riderName ? 'assigned' : undefined,
      prep_time_minutes: Number(body?.prep_time_minutes || 15),
    };
    await setSetting(env, orgId, 'aggregator_order_meta', metaMap);

    await appendWebhookLog(orgId, {
      id: crypto.randomUUID(),
      platform,
      external_order_id: externalOrderId,
      order_number: orderNumber,
      items_count: resolvedItems.length,
      total: grandTotal,
      status: 'accepted_201',
      timestamp: now,
    });

    return Response.json(
      {
        ok: true,
        order: {
          id: orderId,
          order_number: orderNumber,
          external_order_id: externalOrderId,
          online_platform: platform,
          total: grandTotal,
          status: 'pending',
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[pos-parity] Unhandled error:', err);
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
