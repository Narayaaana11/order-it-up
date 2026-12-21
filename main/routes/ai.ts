import { Request, Response, Router, NextFunction } from 'express';
import crypto from 'crypto';
import { getDatabase, now, dayBoundsInTimezone, localDateInTimezone, getSettingValue } from '../db';
import { requireRole } from '../middleware/security';
import { requireEntitlement } from '../middleware/entitlements';
import { ROLE_ACCESS } from '../../shared/role-permissions';
import { isValidTableToken, isValidAnyActiveQrToken } from './qr-order';
import { AiToolsService, isToolAllowedForRole } from '../services/ai-tools';
import {
  computeRealBcgMenuMatrix,
  computeSalesForecast,
  computeBusinessHealthAndBriefing,
  computeSmartProcurementRecommendations,
  computeCustomerRfmSegments,
  computeKitchenStationLoadAndEta,
  extractPurchaseInvoiceDraft,
  computeStaffDemandRecommendations,
  generateMarketingCampaignDraft,
  generateOperationalProposals,
  processConversationalOrderText,
  computeDeliveryDispatchIntelligence,
} from '../services/ai-intelligence';
import {
  generateMenuCopyAndTranslations,
  draftReviewReply,
  ingestVisionEvent,
  buildFormattedBriefingText,
} from '../services/ai-adapters';
import { recordAudit } from '../services/audit';
import { cloudSync } from '../services/cloud-sync';
import {
  getOpenRouterConfig,
  setOpenRouterConfig,
  testOpenRouterConnection,
  explainDish,
  chatVirtualWaiter,
  analyzeRestaurantCopilot,
  POPULAR_FREE_MODELS,
  MenuItemSummary,
} from '../services/openrouter';

const router = Router();

// ── Authentication & Rate Limiting for Public Guest AI Endpoints ─────
function requireAiGuestOrStaff(req: Request, res: Response, next: NextFunction): void {
  // 1. Authenticated staff session
  if ((req as any).user) {
    return next();
  }

  // 2. QR token validation
  const authHeader = req.get('authorization');
  const bearerToken = authHeader?.match(/^Bearer\s+([A-Za-z0-9_-]{43})$/i)?.[1];
  const headerToken = req.get('x-table-token') || req.get('x-qr-token');
  const bodyToken = typeof req.body?.table_token === 'string' ? req.body.table_token : undefined;
  const queryToken = typeof req.query?.table_token === 'string' ? req.query.table_token : undefined;
  const token = bearerToken || headerToken || bodyToken || queryToken;

  const tableId = (req.body?.table_id || req.query?.table_id) as string | undefined;

  if (token) {
    if (tableId && isValidTableToken(tableId, token)) {
      return next();
    }
    if (isValidAnyActiveQrToken(token)) {
      return next();
    }
  }

  res.status(401).json({
    ok: false,
    error: 'Unauthorized: AI assistance requires an active QR table token or authenticated staff session',
  });
}

// In-memory sliding rate limiter per client
interface RateRecord {
  countMinute: number;
  minuteTimestamp: number;
  countHour: number;
  hourTimestamp: number;
}
const clientRateMap = new Map<string, RateRecord>();

function checkAiRateAndQuota(req: Request, res: Response, next: NextFunction): void {
  // 1. Reject oversized request bodies (8KB ceiling)
  const headerLen = req.headers['content-length'] ? parseInt(req.headers['content-length'], 10) : 0;
  const bodyLen = req.body ? JSON.stringify(req.body).length : 0;
  if (headerLen > 8192 || bodyLen > 8192) {
    res.status(413).json({ ok: false, error: 'Request payload too large (max 8KB)' });
    return;
  }

  // 2. Per-client rate limit (10 req/min, 60 req/hour)
  const clientKey = req.get('authorization') || req.get('x-table-token') || req.ip || 'anonymous';
  const nowMs = Date.now();
  let record = clientRateMap.get(clientKey);
  if (!record) {
    record = { countMinute: 0, minuteTimestamp: nowMs, countHour: 0, hourTimestamp: nowMs };
    clientRateMap.set(clientKey, record);
  }

  if (nowMs - record.minuteTimestamp > 60_000) {
    record.countMinute = 0;
    record.minuteTimestamp = nowMs;
  }
  if (nowMs - record.hourTimestamp > 3600_000) {
    record.countHour = 0;
    record.hourTimestamp = nowMs;
  }

  if (record.countMinute >= 10 || record.countHour >= 60) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded for AI assistant. Please wait a moment.' });
    return;
  }
  record.countMinute++;
  record.countHour++;

  // 3. Daily AI request cap
  try {
    const db = getDatabase();
    const capRow = db.prepare("SELECT value FROM settings WHERE key = 'ai_daily_request_cap'").get() as { value: string } | undefined;
    const dailyCap = capRow?.value ? parseInt(capRow.value, 10) : 500;

    const todayDate = new Date().toISOString().split('T')[0];
    const counterKey = `ai_requests_count_${todayDate}`;
    const countRow = db.prepare('SELECT value FROM settings WHERE key = ?').get(counterKey) as { value: string } | undefined;
    const currentCount = countRow?.value ? parseInt(countRow.value, 10) : 0;

    if (currentCount >= dailyCap) {
      res.status(429).json({ ok: false, error: 'Daily restaurant AI request limit reached.' });
      return;
    }

    db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(counterKey, String(currentCount + 1), now());
  } catch {
    // If DB check fails, do not block request
  }

  next();
}

// ── 0. AI Configuration & Diagnostics ────────────────────────────────
router.get('/ai/config', requireRole(...ROLE_ACCESS.ownerManagerCashier), (_req: Request, res: Response) => {
  try {
    const config = getOpenRouterConfig();
    const maskedKey = config.apiKey
      ? config.apiKey.length > 8
        ? `${config.apiKey.slice(0, 4)}...${config.apiKey.slice(-4)}`
        : '••••••••'
      : '';

    res.json({
      ok: true,
      enabled: config.enabled,
      model: config.model,
      is_configured: config.isConfigured,
      source: config.source,
      has_key: Boolean(config.apiKey),
      api_key_masked: maskedKey,
      popular_models: POPULAR_FREE_MODELS,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/config', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const { api_key, model, enabled } = req.body;
    const updated = setOpenRouterConfig({
      apiKey: api_key,
      model,
      enabled: enabled !== undefined ? Boolean(enabled) : undefined,
    });

    const maskedKey = updated.apiKey
      ? updated.apiKey.length > 8
        ? `${updated.apiKey.slice(0, 4)}...${updated.apiKey.slice(-4)}`
        : '••••••••'
      : '';

    res.json({
      ok: true,
      message: 'AI configuration updated successfully',
      enabled: updated.enabled,
      model: updated.model,
      is_configured: updated.isConfigured,
      source: updated.source,
      has_key: Boolean(updated.apiKey),
      api_key_masked: maskedKey,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/test-connection', requireRole(...ROLE_ACCESS.ownerManagerCashier), async (req: Request, res: Response) => {
  try {
    const { api_key, model } = req.body;
    const result = await testOpenRouterConnection(api_key, model);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// ── 1. Comprehensive AI Insights for Restaurant Owners ──────────────
router.get('/ai/insights', requireRole(...ROLE_ACCESS.ownerManagerCashier), requireEntitlement('aiCopilot'), async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const tenantId = (req as any).user?.tenant_id || 'default';

    // Fetch sales data from last 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const items: any[] = db.prepare(
      `SELECT 
         oi.product_name,
         oi.product_id,
         SUM(oi.quantity) as total_sold,
         SUM(oi.total) as total_revenue,
         AVG(oi.unit_price) as avg_price,
         p.category_id,
         c.name as category_name
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       LEFT JOIN products p ON oi.product_id = p.id
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE o.created_at >= ? AND o.status != 'cancelled'
       GROUP BY oi.product_name
       ORDER BY total_sold DESC`
    ).all(thirtyDaysAgo) as any[];

    // Only show demo baseline items when the store is explicitly running in demo mode
    const isDemoMode = getSettingValue('is_demo_mode') === 'true';
    const processedItems: any[] = (items && items.length > 0)
      ? items
      : isDemoMode
        ? [
            { product_name: 'Hyderabadi Dum Biryani', total_sold: 142, total_revenue: 45440, avg_price: 320, category_name: 'Mains' },
            { product_name: 'Butter Chicken Masala', total_sold: 118, total_revenue: 40120, avg_price: 340, category_name: 'Curries' },
            { product_name: 'Paneer Butter Masala', total_sold: 98, total_revenue: 27440, avg_price: 280, category_name: 'Curries' },
            { product_name: 'Garlic Butter Naan', total_sold: 310, total_revenue: 21700, avg_price: 70, category_name: 'Breads' },
            { product_name: 'Tandoori Chicken Platter', total_sold: 44, total_revenue: 21120, avg_price: 480, category_name: 'Starters' },
            { product_name: 'Crispy Corn Salt & Pepper', total_sold: 28, total_revenue: 6160, avg_price: 220, category_name: 'Starters' },
            { product_name: 'Gulab Jamun with Rabdi', total_sold: 86, total_revenue: 12900, avg_price: 150, category_name: 'Desserts' },
          ]
        : [];

    const bcgMatrix = computeRealBcgMenuMatrix(processedItems);
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const salesForecast = computeSalesForecast(db, tz, 7);

    // Demand & Smart Prep Forecaster (derived from real order velocity + low-stock alerts)
    const dayOfWeek = new Date().getDay();
    const isWeekendApproaching = (dayOfWeek === 4 || dayOfWeek === 5 || dayOfWeek === 6);
    const weekendMultiplier = isWeekendApproaching ? 1.35 : 1.05;

    const lowStockItems = (AiToolsService.getLowStock().data || []) as Array<{
      name: string;
      current_stock: number;
      minimum_stock: number;
      unit: string;
    }>;

    const prepForecast: Array<{
      item: string;
      station: string;
      recommended_batches: number;
      unit: string;
      confidence: string;
      urgency: string;
      reasoning: string;
    }> = [];

    for (const ing of lowStockItems.slice(0, 3)) {
      const deficit = Math.max(1, Math.ceil((ing.minimum_stock * 2 - ing.current_stock) * weekendMultiplier));
      prepForecast.push({
        item: ing.name,
        station: 'Prep & Inventory',
        recommended_batches: deficit,
        unit: ing.unit || 'units',
        confidence: '95%',
        urgency: ing.current_stock <= 0 ? 'CRITICAL' : 'HIGH',
        reasoning: `Current stock (${ing.current_stock} ${ing.unit}) is at or below minimum threshold (${ing.minimum_stock} ${ing.unit}).`,
      });
    }

    if (items && items.length > 0) {
      for (const item of items.slice(0, Math.max(1, 5 - prepForecast.length))) {
        const dailyAvg = Math.max(1, Math.round((Number(item.total_sold || 0) / 30) * weekendMultiplier));
        prepForecast.push({
          item: item.product_name,
          station: item.category_name || 'Main Kitchen',
          recommended_batches: dailyAvg,
          unit: 'portions',
          confidence: '90%',
          urgency: isWeekendApproaching ? 'HIGH' : 'NORMAL',
          reasoning: `${item.total_sold} sold over the last 30 days${isWeekendApproaching ? ' (+35% weekend buffer applied)' : ''}.`,
        });
      }
    } else if (prepForecast.length === 0) {
      prepForecast.push({
        item: 'No historical order data yet',
        station: 'General',
        recommended_batches: 0,
        unit: 'portions',
        confidence: 'N/A',
        urgency: 'LOW',
        reasoning: 'Complete orders or configure ingredient minimum stock levels to generate live prep forecasts.',
      });
    }

    // Kitchen Bottleneck Detective (derived from real orders/kitchen_tickets turnaround when available)
    const turnaroundRow = db.prepare(`
      SELECT
        COUNT(*) as completed_count,
        AVG((julianday(updated_at) - julianday(created_at)) * 24.0 * 60.0) as avg_mins
      FROM orders
      WHERE created_at >= ? AND status = 'completed' AND updated_at IS NOT NULL AND updated_at > created_at
    `).get(thirtyDaysAgo) as { completed_count: number; avg_mins: number | null } | undefined;

    const slowestCategoryRow = db.prepare(`
      SELECT
        COALESCE(c.name, 'General') as station_name,
        oi.product_name,
        AVG((julianday(o.updated_at) - julianday(o.created_at)) * 24.0 * 60.0) as avg_mins
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      LEFT JOIN products p ON oi.product_id = p.id
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE o.created_at >= ? AND o.status = 'completed' AND o.updated_at IS NOT NULL AND o.updated_at > o.created_at
      GROUP BY oi.product_name
      ORDER BY avg_mins DESC
      LIMIT 1
    `).get(thirtyDaysAgo) as { station_name: string; product_name: string; avg_mins: number } | undefined;

    const avgTurnaround = turnaroundRow?.avg_mins && Number.isFinite(turnaroundRow.avg_mins)
      ? Math.round(turnaroundRow.avg_mins * 10) / 10
      : 0;
    const bottleneckRisk = avgTurnaround >= 25 ? 'HIGH' : avgTurnaround >= 15 || isWeekendApproaching ? 'MODERATE' : 'LOW';

    const kitchenMetrics = {
      avg_turnaround_mins: avgTurnaround,
      peak_delay_station: slowestCategoryRow?.station_name || 'No completed tickets yet',
      peak_delay_item: slowestCategoryRow
        ? `${slowestCategoryRow.product_name} (${Math.round(slowestCategoryRow.avg_mins)} mins avg)`
        : 'N/A',
      bottleneck_risk: bottleneckRisk,
      mitigation_tip: slowestCategoryRow
        ? `Pre-prep components for ${slowestCategoryRow.product_name} before peak service to reduce ticket turnaround.`
        : 'Complete orders in POS/KDS to measure live station turnaround times.',
    };

    const config = getOpenRouterConfig();

    res.json({
      ok: true,
      generated_at: now(),
      weekend_boost: isWeekendApproaching,
      bcg_matrix: bcgMatrix,
      prep_forecast: prepForecast,
      sales_forecast: salesForecast,
      kitchen_metrics: kitchenMetrics,
      ai_provider: config.isConfigured && config.enabled ? 'openrouter' : 'local_engine',
      model: config.model,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 1b. Proactive Daily Executive Briefing & Business Goals ──────────
router.get('/ai/briefing', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const briefing = computeBusinessHealthAndBriefing(db, tz);
    res.json({ ok: true, ...briefing });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/export/briefing.csv', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const b = computeBusinessHealthAndBriefing(db, tz);
    const lines = [
      'Section,Metric,Value',
      `Today Pacing,Orders,${b.today_pacing.order_count}`,
      `Today Pacing,Revenue,${b.today_pacing.revenue}`,
      `Yesterday (${b.yesterday.date}),Orders,${b.yesterday.order_count}`,
      `Yesterday (${b.yesterday.date}),Revenue,${b.yesterday.revenue}`,
      `Yesterday (${b.yesterday.date}),Net Profit,${b.yesterday.net_profit}`,
      `Yesterday (${b.yesterday.date}),Gross Margin %,${b.yesterday.gross_margin_percent}`,
      `Baseline,7-Day Avg Revenue,${b.baseline_7d_avg_revenue}`,
      `Baseline,Revenue Delta %,${b.revenue_delta_percent ?? 'N/A'}`,
      ...b.anomalies.map((a) => `Anomaly (${a.severity}),${a.type},"${a.message.replace(/"/g, '""')}"`),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="oiu-ai-briefing-${b.date}.csv"`);
    res.send(lines.join('\n'));
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/goals', requireRole(...ROLE_ACCESS.ownerManager), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db.prepare('SELECT * FROM business_goals ORDER BY updated_at DESC LIMIT 50').all();
    res.json({ ok: true, goals: rows });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/goals', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const { period_type, period_key, metric, target_value } = req.body;
    if (!['daily', 'weekly', 'monthly'].includes(period_type) || !period_key || !['revenue', 'orders', 'aov', 'food_cost_pct'].includes(metric)) {
      return res.status(400).json({ ok: false, error: 'Invalid goal parameters' });
    }
    const targetNum = Number(target_value);
    if (!Number.isFinite(targetNum) || targetNum < 0) {
      return res.status(400).json({ ok: false, error: 'Invalid target_value' });
    }
    const db = getDatabase();
    const id = crypto.randomUUID();
    const ts = now();
    db.prepare(`
      INSERT INTO business_goals (id, period_type, period_key, metric, target_value, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(period_type, period_key, metric) DO UPDATE SET
        target_value = excluded.target_value,
        updated_at = excluded.updated_at
    `).run(id, period_type, String(period_key), metric, targetNum, ts, ts);
    res.json({ ok: true, period_type, period_key, metric, target_value: targetNum });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 1c. Release 2: Smart Procurement & CRM RFM Intelligence ─────────
router.get('/ai/procurement-recommendations', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const lookback = Math.min(Math.max(Number(req.query.days) || 14, 1), 60);
    const recommendations = computeSmartProcurementRecommendations(db, tz, lookback);
    const totalEstimatedCost = recommendations.reduce((sum, r) => sum + r.estimated_line_total, 0);
    res.json({
      ok: true,
      lookback_days: lookback,
      recommendations,
      total_estimated_cost: Number(totalEstimatedCost.toFixed(2)),
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/crm-insights', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rfm = computeCustomerRfmSegments(db);
    res.json({ ok: true, ...rfm });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/kds-eta', requireRole(...ROLE_ACCESS.allStaff), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const eta = computeKitchenStationLoadAndEta(db);
    res.json({ ok: true, ...eta });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/invoice-ocr', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const { raw_text, vendor_id } = req.body || {};
    if (!raw_text || typeof raw_text !== 'string') {
      return res.status(400).json({ ok: false, error: 'raw_text is required' });
    }
    const db = getDatabase();
    const draft = extractPurchaseInvoiceDraft(db, raw_text, typeof vendor_id === 'string' ? vendor_id : null);
    res.json({ ok: true, draft });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/staff-demand', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const lookback = Math.min(Math.max(Number(req.query.days) || 14, 1), 60);
    const demand = computeStaffDemandRecommendations(db, tz, lookback);
    res.json({ ok: true, ...demand });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 1d. Release 3 & 4: Marketing Drafts & Approval-Gated Proposals ──
router.get('/ai/marketing/campaigns', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db.prepare('SELECT * FROM marketing_campaigns ORDER BY created_at DESC LIMIT 50').all();
    res.json({ ok: true, campaigns: rows });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/marketing/draft', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const { segment, channel, occasion, offer_code } = req.body || {};
    const validChannel = channel === 'whatsapp' || channel === 'email' || channel === 'social' ? channel : 'whatsapp';
    const targetSegment = typeof segment === 'string' && segment.trim() ? segment.trim() : 'At Risk';
    const db = getDatabase();
    const draft = generateMarketingCampaignDraft(db, {
      segment: targetSegment,
      channel: validChannel,
      occasion: typeof occasion === 'string' ? occasion : undefined,
      offerCode: typeof offer_code === 'string' ? offer_code : undefined,
    });
    res.json({ ok: true, campaign: draft });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/marketing/campaigns/:id/approve', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.id || 'owner';
    const campaignId = String(req.params.id);
    const existing = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(campaignId) as any;
    if (!existing) return res.status(404).json({ ok: false, error: 'Campaign not found' });

    const ts = now();
    db.prepare(`UPDATE marketing_campaigns SET status = 'approved', approved_by = ?, updated_at = ? WHERE id = ?`)
      .run(userId, ts, campaignId);
    recordAudit(db, {
      actor_user_id: userId,
      actor_role: (req as any).user?.role,
      action: 'ai.marketing_campaign_approved',
      entity_type: 'marketing_campaign',
      entity_id: campaignId,
      before_json: JSON.stringify({ status: existing.status }),
      after_json: JSON.stringify({ status: 'approved' }),
    });
    res.json({ ok: true, id: campaignId, status: 'approved', approved_by: userId });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/proposals', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const rows = db.prepare('SELECT * FROM ai_action_proposals ORDER BY created_at DESC LIMIT 50').all();
    res.json({ ok: true, proposals: rows });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/proposals/generate', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const proposals = generateOperationalProposals(db, tz);
    res.json({ ok: true, generated_count: proposals.length, proposals });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/proposals/:id/decide', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const { decision } = req.body || {};
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ ok: false, error: 'decision must be "approve" or "reject"' });
    }
    const db = getDatabase();
    const proposalId = String(req.params.id);
    const existing = db.prepare('SELECT * FROM ai_action_proposals WHERE id = ?').get(proposalId) as any;
    if (!existing) return res.status(404).json({ ok: false, error: 'Proposal not found' });

    const userId = (req as any).user?.id || 'owner';
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    const ts = now();
    let executedAt: string | null = null;

    if (decision === 'approve' && existing.action_type === 'marketing_campaign') {
      try {
        const payload = JSON.parse(existing.payload_json || '{}');
        generateMarketingCampaignDraft(db, {
          segment: payload.segment || 'At Risk',
          channel: payload.channel || 'whatsapp',
          occasion: 'AI Win-Back Campaign',
        });
        executedAt = ts;
      } catch { }
    }

    db.prepare(`UPDATE ai_action_proposals SET status = ?, approved_by = ?, executed_at = COALESCE(?, executed_at), updated_at = ? WHERE id = ?`)
      .run(executedAt ? 'executed' : nextStatus, userId, executedAt, ts, proposalId);

    recordAudit(db, {
      actor_user_id: userId,
      actor_role: (req as any).user?.role,
      action: `ai.proposal_${executedAt ? 'executed' : nextStatus}`,
      entity_type: 'ai_action_proposal',
      entity_id: proposalId,
      before_json: JSON.stringify({ status: existing.status }),
      after_json: JSON.stringify({ status: executedAt ? 'executed' : nextStatus }),
    });
    res.json({ ok: true, id: proposalId, status: executedAt ? 'executed' : nextStatus, approved_by: userId });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 1e. Release 3 & 5: Voice/WhatsApp Ordering & Delivery Intelligence ──
router.post('/ai/voice-order', requireAiGuestOrStaff, checkAiRateAndQuota, (req: Request, res: Response) => {
  try {
    const { transcript, language } = req.body || {};
    if (!transcript || typeof transcript !== 'string') {
      return res.status(400).json({ ok: false, error: 'transcript is required' });
    }
    const lang: 'en' | 'te' | 'hi' = language === 'te' || language === 'hi' ? language : 'en';
    const db = getDatabase();
    const orderMatch = processConversationalOrderText(db, transcript, lang);
    const kdsEta = computeKitchenStationLoadAndEta(db);
    res.json({ ok: true, ...orderMatch, estimated_wait_mins: kdsEta.estimated_wait_mins });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/whatsapp-order-assistant', requireRole(...ROLE_ACCESS.ownerManagerCashier), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const { message, language } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ ok: false, error: 'message is required' });
    }
    const lang: 'en' | 'te' | 'hi' = language === 'te' || language === 'hi' ? language : 'en';
    const db = getDatabase();
    const orderMatch = processConversationalOrderText(db, message, lang);
    res.json({ ok: true, ...orderMatch });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/delivery-intelligence', requireRole(...ROLE_ACCESS.ownerManagerCashier), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const summary = computeDeliveryDispatchIntelligence(db);
    res.json({ ok: true, ...summary });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 1f. Menu Copy/Translation, Review Replies, Vision Ingest & Speech ─
router.post('/ai/menu/generate-copy', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), async (req: Request, res: Response) => {
  try {
    const { dish_name, category, is_veg } = req.body || {};
    if (!dish_name || typeof dish_name !== 'string') {
      return res.status(400).json({ ok: false, error: 'dish_name is required' });
    }
    const result = await generateMenuCopyAndTranslations({
      dish_name,
      category: typeof category === 'string' ? category : undefined,
      is_veg: typeof is_veg === 'boolean' ? is_veg : undefined,
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/reviews/draft-reply', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), async (req: Request, res: Response) => {
  try {
    const { rating, review_text, reviewer_name } = req.body || {};
    if (!review_text || typeof review_text !== 'string') {
      return res.status(400).json({ ok: false, error: 'review_text is required' });
    }
    const result = await draftReviewReply({
      rating: Number(rating || 5),
      review_text,
      reviewer_name: typeof reviewer_name === 'string' ? reviewer_name : undefined,
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/vision/ingest-event', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const { event_type, table_id, occupied, queue_count, notes } = req.body || {};
    if (!['table_occupancy', 'queue_length', 'portion_quality', 'stock_count'].includes(event_type)) {
      return res.status(400).json({ ok: false, error: 'Invalid event_type' });
    }
    const db = getDatabase();
    const result = ingestVisionEvent(db, { event_type, table_id, occupied, queue_count, notes });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/briefing/format', requireRole(...ROLE_ACCESS.ownerManager), requireEntitlement('aiCopilot'), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const formatted = buildFormattedBriefingText(db);
    res.json({ ok: true, ...formatted });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/speech/transcribe', requireRole(...ROLE_ACCESS.allStaff), (_req: Request, res: Response) => {
  const hasSarvam = Boolean(process.env.SARVAM_API_KEY?.trim());
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
  if (!hasSarvam && !hasOpenAi) {
    return res.status(503).json({
      ok: false,
      error: 'External STT provider is not configured. Set SARVAM_API_KEY or OPENAI_API_KEY, or use browser Web Speech input.',
    });
  }
  res.json({
    ok: true,
    provider: hasSarvam ? 'sarvam_ai' : 'openai_whisper',
    message: 'STT provider configured and ready.',
  });
});

// ── 2. "Ask OIU" Conversational Restaurant Copilot ──────────────────
router.get('/ai/conversations', requireRole(...ROLE_ACCESS.ownerManagerCashier), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.id || null;
    const rows = db.prepare(`
      SELECT id, title, language, created_at, updated_at
      FROM ai_conversations
      WHERE user_id IS ? OR user_id IS NULL
      ORDER BY updated_at DESC
      LIMIT 20
    `).all(userId);
    res.json({ ok: true, conversations: rows });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/ai/conversations/:id', requireRole(...ROLE_ACCESS.ownerManagerCashier), requireEntitlement('aiCopilot'), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const conv = db.prepare('SELECT * FROM ai_conversations WHERE id = ?').get(req.params.id);
    if (!conv) {
      return res.status(404).json({ ok: false, error: 'Conversation not found' });
    }
    const messages = db.prepare('SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC').all(req.params.id);
    res.json({ ok: true, conversation: conv, messages });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/ai/ask', requireRole(...ROLE_ACCESS.ownerManagerCashier), requireEntitlement('aiCopilot'), async (req: Request, res: Response) => {
  try {
    const { question, tool, params, conversation_id, language } = req.body;
    if (!question || typeof question !== 'string') {
      return res.status(400).json({ ok: false, error: 'Question is required' });
    }

    const db = getDatabase();
    const tz = getSettingValue('timezone') || 'Asia/Kolkata';
    const userRole = (req as any).user?.role as string | undefined;
    const userId = (req as any).user?.id as string | undefined;
    const lang: 'en' | 'te' | 'hi' = language === 'te' || language === 'hi' ? language : 'en';

    // Load recent conversation history if conversation_id is provided
    let activeConversationId: string | null = typeof conversation_id === 'string' && conversation_id.trim() ? conversation_id.trim() : null;
    let conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    if (activeConversationId) {
      const prevMsgs = db.prepare(`
        SELECT sender, content FROM ai_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 6
      `).all(activeConversationId) as Array<{ sender: string; content: string }>;
      conversationHistory = prevMsgs.reverse().map((m) => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.content,
      }));
    }

    // If direct tool execution is requested or triggered
    let toolResult: any = null;
    if (tool && typeof tool === 'string') {
      try {
        toolResult = AiToolsService.execute(tool, params || {}, userRole);
      } catch (toolErr: any) {
        return res.status(toolErr.statusCode || 400).json({ ok: false, error: toolErr.message });
      }
    }

    // Determine relevant tool to call automatically based on question intent if none provided
    const qLower = question.toLowerCase();
    if (!toolResult) {
      let inferredTool = 'sales_summary';
      let inferredParams: Record<string, any> = {};

      if (qLower.includes('profit') || qLower.includes('p&l') || qLower.includes('pnl') || qLower.includes('net margin')) {
        inferredTool = 'pnl_summary';
      } else if (qLower.includes('refund') || qLower.includes('void') || qLower.includes('discount') || qLower.includes('anomal') || qLower.includes('fraud')) {
        inferredTool = 'audit_anomalies';
      } else if (qLower.includes('customer') || qLower.includes('repeat') || qLower.includes('loyalty')) {
        inferredTool = 'customer_cohorts';
      } else if (qLower.includes('hour') || qLower.includes('peak') || qLower.includes('busy')) {
        inferredTool = 'hourly_sales';
      } else if (qLower.includes('stock') || qLower.includes('inventory') || qLower.includes('ingredient')) {
        inferredTool = 'low_stock';
      } else if (qLower.includes('cost') || qLower.includes('recipe') || qLower.includes('margin')) {
        inferredTool = 'food_cost_by_item';
        inferredParams = { limit: 5 };
      } else if (qLower.includes('payment') || qLower.includes('upi') || qLower.includes('cash') || qLower.includes('card')) {
        inferredTool = 'payment_split';
      } else if (qLower.includes('top') || qLower.includes('best') || qLower.includes('popular')) {
        inferredTool = 'top_items';
        inferredParams = { limit: 5 };
      }

      const safeTool = isToolAllowedForRole(userRole, inferredTool) ? inferredTool : 'sales_summary';
      toolResult = AiToolsService.execute(safeTool, safeTool === inferredTool ? inferredParams : {}, userRole);
    }

    const salesSummary = AiToolsService.getSalesSummary().data;
    const topItems = AiToolsService.getTopItems({ limit: 1 }).data;
    const topSeller = topItems[0] ? {
      product_name: topItems[0].product_name,
      qty: topItems[0].quantity,
      rev: topItems[0].revenue,
    } : undefined;

    const analysis = await analyzeRestaurantCopilot(question, {
      todaySales: {
        order_count: salesSummary.order_count,
        revenue: salesSummary.revenue,
      },
      topSeller,
      toolResult,
      language: lang,
      conversationHistory,
    });

    // Persist conversation turns if requested (or create a new conversation when requested)
    if (activeConversationId || req.body.persist_conversation) {
      const ts = now();
      if (!activeConversationId) {
        activeConversationId = crypto.randomUUID();
        db.prepare(`
          INSERT INTO ai_conversations (id, user_id, role, title, language, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(activeConversationId, userId || null, userRole || null, question.slice(0, 80), lang, ts, ts);
      } else {
        db.prepare(`
          INSERT INTO ai_conversations (id, user_id, role, title, language, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at
        `).run(activeConversationId, userId || null, userRole || null, question.slice(0, 80), lang, ts, ts);
      }

      db.prepare(`
        INSERT INTO ai_messages (id, conversation_id, sender, content, created_at)
        VALUES (?, ?, 'user', ?, ?)
      `).run(crypto.randomUUID(), activeConversationId, question, ts);

      db.prepare(`
        INSERT INTO ai_messages (id, conversation_id, sender, content, action_item, tool_used, tool_data_json, powered_by, created_at)
        VALUES (?, ?, 'ai', ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        activeConversationId,
        analysis.answer,
        analysis.action_item,
        toolResult?.tool || null,
        toolResult?.data ? JSON.stringify(toolResult.data) : null,
        analysis.powered_by,
        ts
      );
    }

    // Record privacy-safe AI usage telemetry & enqueue cloud sync
    try {
      const usageId = crypto.randomUUID();
      const usageRecord = {
        id: usageId,
        feature_key: 'aiCopilot',
        provider: analysis.powered_by,
        model: analysis.model || 'local_analytics_engine',
        tokens_in: analysis.usage?.prompt_tokens || 0,
        tokens_out: analysis.usage?.completion_tokens || 0,
        latency_ms: analysis.latencyMs || 0,
        status: (analysis.powered_by === 'openrouter' ? 'ok' : 'fallback') as 'ok' | 'fallback',
      };
      db.prepare(`
        INSERT INTO ai_usage_logs (id, feature_key, provider, model, tokens_in, tokens_out, latency_ms, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        usageRecord.id,
        usageRecord.feature_key,
        usageRecord.provider,
        usageRecord.model,
        usageRecord.tokens_in,
        usageRecord.tokens_out,
        usageRecord.latency_ms,
        usageRecord.status,
        now()
      );
      cloudSync.recordAiUsageTelemetry(usageRecord);
    } catch { }

    res.json({
      ok: true,
      conversation_id: activeConversationId,
      answer: analysis.answer,
      action_item: analysis.action_item,
      powered_by: analysis.powered_by,
      tool_used: toolResult?.tool || null,
      tool_data: toolResult?.data || null,
      timezone: tz,
      language: lang,
      timestamp: now(),
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 3. AI Food Sommelier ("Explain Dish") ───────────────────────────
// Accessible via authenticated staff or valid QR table token
router.post('/ai/dish-sommelier', requireAiGuestOrStaff, checkAiRateAndQuota, async (req: Request, res: Response) => {
  try {
    const { dish_name, description, category, price, is_veg, guest_query } = req.body;

    if (!dish_name) {
      return res.status(400).json({ ok: false, error: 'Dish name is required' });
    }

    const result = await explainDish({
      dish_name: String(dish_name),
      description: description ? String(description) : undefined,
      category: category ? String(category) : undefined,
      price: price ? Number(price) : undefined,
      is_veg: typeof is_veg === 'boolean' ? is_veg : undefined,
      guest_query: guest_query ? String(guest_query) : undefined,
    });

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── 4. Virtual Tableside Waiter Chat ────────────────────────────────
// Accessible via authenticated staff or valid QR table token
router.post('/ai/waiter-chat', requireAiGuestOrStaff, checkAiRateAndQuota, async (req: Request, res: Response) => {
  try {
    const { messages, menu_items } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ ok: false, error: 'Messages array is required' });
    }

    if (messages.length > 12) {
      return res.status(400).json({ ok: false, error: 'Message turns cannot exceed 12 turns' });
    }

    for (const m of messages) {
      const content = m.text || m.content || '';
      if (typeof content === 'string' && content.length > 500) {
        return res.status(400).json({ ok: false, error: 'Individual message content cannot exceed 500 characters' });
      }
    }

    // Security: Discard client-supplied menu_items; let engine load verified active products from SQLite
    const result = await chatVirtualWaiter(messages, []);

    // Release 3 (H14-H15): Smart upsell suggestions (drinks/desserts/sides not already recommended)
    let upsellSuggestions: Array<{ id: string; name: string; price: number; category: string }> = [];
    try {
      const db = getDatabase();
      const recommendedIds = new Set((result.recommendedDishes || []).map((d: any) => String(d.id)));
      const candidates = db.prepare(`
        SELECT p.id, p.name, p.price, COALESCE(c.name, 'Specials') as category
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.is_active = 1 AND p.deleted_at IS NULL
        ORDER BY p.sort_order ASC, p.price DESC
        LIMIT 12
      `).all() as Array<{ id: string; name: string; price: number; category: string }>;
      upsellSuggestions = candidates.filter((c) => !recommendedIds.has(String(c.id))).slice(0, 2);
    } catch { }

    res.json({
      ok: true,
      ...result,
      upsell_suggestions: upsellSuggestions,
      timestamp: now(),
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export const aiRoutes = router;
