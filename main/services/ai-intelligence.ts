/**
 * Deterministic Business Intelligence, BCG Menu Engineering & Demand Forecasting Engine
 *
 * All monetary, margin, and forecasting math runs deterministically on SQLite
 * without requiring an external LLM or internet connectivity.
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { dayBoundsInTimezone, localDateInTimezone } from '../db';
import { calculateProductRecipeCost } from './inventory-engine';
import { AiToolsService } from './ai-tools';

export interface BcgMatrixItem {
  product_id?: string | null;
  name: string;
  sold: number;
  revenue: number;
  avg_price: number;
  recipe_cost: number | null;
  margin_percent: number;
  has_recipe_cost: boolean;
  category: string;
  strategy: string;
  advice: string;
}

export interface BcgMatrixResult {
  stars: BcgMatrixItem[];
  plowhorses: BcgMatrixItem[];
  puzzles: BcgMatrixItem[];
  dogs: BcgMatrixItem[];
}

export interface ForecastDay {
  forecast_date: string;
  day_of_week: string;
  predicted_revenue: number;
  confidence_low: number;
  confidence_high: number;
  is_weekend: boolean;
}

export interface DailyBriefingResult {
  generated_at: string;
  timezone: string;
  date: string;
  yesterday: {
    date: string;
    order_count: number;
    revenue: number;
    net_profit: number;
    gross_margin_percent: number;
  };
  today_pacing: {
    order_count: number;
    revenue: number;
  };
  baseline_7d_avg_revenue: number;
  revenue_delta_percent: number | null;
  anomalies: Array<{
    type: 'revenue_drop' | 'expense_spike' | 'low_stock' | 'audit_alert';
    severity: 'info' | 'warning' | 'critical';
    message: string;
  }>;
  top_items_yesterday: Array<{ product_name: string; quantity: number; revenue: number }>;
  goals: Array<{
    period_type: string;
    metric: string;
    target_value: number;
    actual_value: number;
    attainment_percent: number;
  }>;
}

function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes the 4-quadrant BCG Menu Engineering Matrix using real recipe COGS when available.
 */
export function computeRealBcgMenuMatrix(
  items: Array<{
    product_id?: string | null;
    product_name: string;
    total_sold: number;
    total_revenue: number;
    avg_price: number;
    category_name?: string | null;
  }>
): BcgMatrixResult {
  const matrix: BcgMatrixResult = { stars: [], plowhorses: [], puzzles: [], dogs: [] };
  if (!items || items.length === 0) return matrix;

  const totalVolume = items.reduce((acc, i) => acc + Number(i.total_sold || 0), 0);
  const avgVolume = totalVolume / items.length;

  for (const item of items) {
    const volume = Number(item.total_sold || 0);
    const price = Number(item.avg_price || 0);
    const recipeCost = item.product_id ? calculateProductRecipeCost(String(item.product_id)) : 0;
    const hasRecipeCost = recipeCost > 0 && price > 0;

    // Use real contribution margin when recipe COGS exists; otherwise fall back to category/price heuristic
    const marginPercent = hasRecipeCost
      ? Number((((price - recipeCost) / price) * 100).toFixed(1))
      : item.category_name === 'Breads' || item.category_name === 'Beverages' || item.category_name === 'Desserts' || price > 300
        ? 68
        : 45;

    const isHighMargin = marginPercent >= 60;
    const isHighVolume = volume >= avgVolume;

    const base = {
      product_id: item.product_id || null,
      name: item.product_name,
      sold: volume,
      revenue: Number(item.total_revenue || volume * price),
      avg_price: price,
      recipe_cost: hasRecipeCost ? Number(recipeCost.toFixed(2)) : null,
      margin_percent: marginPercent,
      has_recipe_cost: hasRecipeCost,
      category: item.category_name || 'General',
    };

    if (isHighVolume && isHighMargin) {
      matrix.stars.push({
        ...base,
        strategy: 'Protect Quality & Speed',
        advice: 'High volume and strong margin. Keep recipe standardized and feature prominently.',
      });
    } else if (isHighVolume && !isHighMargin) {
      matrix.plowhorses.push({
        ...base,
        strategy: 'Price & Portion Optimization',
        advice: `High guest demand (${marginPercent}% margin). Test a modest price lift or pair with high-margin add-ons.`,
      });
    } else if (!isHighVolume && isHighMargin) {
      matrix.puzzles.push({
        ...base,
        strategy: 'Promote & Upsell',
        advice: `Strong ${marginPercent}% margin but lower volume. Train staff and QR menu to upsell alongside bestsellers.`,
      });
    } else {
      matrix.dogs.push({
        ...base,
        strategy: 'Reformulate or Retire',
        advice: 'Low volume and lower margin. Consider refreshing recipe cost or replacing with a seasonal special.',
      });
    }
  }

  return matrix;
}

/**
 * Generates a 7-day deterministic revenue forecast from 28-day day-of-week history and caches it in ai_forecasts.
 */
export function computeSalesForecast(
  db: Database.Database,
  tz: string,
  daysAhead = 7
): ForecastDay[] {
  const today = localDateInTimezone(new Date(), tz);
  const start28 = shiftLocalDate(today, -28);
  const [startUtc] = dayBoundsInTimezone(start28, tz);
  const [, endUtc] = dayBoundsInTimezone(today, tz);

  const orders = db.prepare(`
    SELECT created_at, total
    FROM orders
    WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
  `).all(startUtc, endUtc) as Array<{ created_at: string; total: number }>;

  const dailyTotals = new Map<string, number>();
  for (const ord of orders) {
    try {
      const utcInstant = new Date(ord.created_at.includes('T') ? ord.created_at : `${ord.created_at.replace(' ', 'T')}Z`);
      const localDay = localDateInTimezone(utcInstant, tz);
      dailyTotals.set(localDay, (dailyTotals.get(localDay) || 0) + Number(ord.total || 0));
    } catch { }
  }

  // Bucket historical revenue by weekday (0=Sun .. 6=Sat)
  const dowBuckets: number[][] = Array.from({ length: 7 }, () => []);
  for (const [dayStr, rev] of dailyTotals.entries()) {
    const [y, m, d] = dayStr.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    dowBuckets[dow].push(rev);
  }

  const allRevs = Array.from(dailyTotals.values());
  const overallAvg = allRevs.length > 0 ? allRevs.reduce((a, b) => a + b, 0) / allRevs.length : 0;
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const upsertStmt = db.prepare(`
    INSERT INTO ai_forecasts (id, forecast_date, scope, target_id, predicted_value, confidence_low, confidence_high, model_version, generated_at, expires_at)
    VALUES (?, ?, 'daily_revenue', 'all', ?, ?, ?, 'ewma-dow-v1', ?, ?)
    ON CONFLICT(forecast_date, scope, target_id) DO UPDATE SET
      predicted_value = excluded.predicted_value,
      confidence_low = excluded.confidence_low,
      confidence_high = excluded.confidence_high,
      generated_at = excluded.generated_at,
      expires_at = excluded.expires_at
  `);

  const results: ForecastDay[] = [];
  const generatedAt = new Date().toISOString();

  for (let i = 1; i <= daysAhead; i++) {
    const targetDate = shiftLocalDate(today, i);
    const [y, m, d] = targetDate.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const samples = dowBuckets[dow];
    const base = samples.length > 0
      ? samples.reduce((a, b) => a + b, 0) / samples.length
      : overallAvg;

    const predicted = Math.round(base);
    const low = Math.round(predicted * 0.85);
    const high = Math.round(predicted * 1.15);

    try {
      upsertStmt.run(crypto.randomUUID(), targetDate, predicted, low, high, generatedAt, expiresAt);
    } catch { }

    results.push({
      forecast_date: targetDate,
      day_of_week: dayNames[dow],
      predicted_revenue: predicted,
      confidence_low: low,
      confidence_high: high,
      is_weekend: dow === 0 || dow === 5 || dow === 6,
    });
  }

  return results;
}

/**
 * Generates a proactive daily executive briefing with anomaly detection and goal attainment.
 */
export function computeBusinessHealthAndBriefing(
  db: Database.Database,
  tz: string
): DailyBriefingResult {
  const today = localDateInTimezone(new Date(), tz);
  const yesterday = shiftLocalDate(today, -1);
  const baselineStart = shiftLocalDate(today, -8);
  const baselineEnd = shiftLocalDate(today, -2);

  const yesterdayPnl = AiToolsService.getPnlSummary({ startDate: yesterday, endDate: yesterday }).data;
  const todaySales = AiToolsService.getSalesSummary({ startDate: today, endDate: today }).data;
  const baselineSales = AiToolsService.getSalesSummary({ startDate: baselineStart, endDate: baselineEnd }).data;
  const topItemsYesterday = AiToolsService.getTopItems({ limit: 3, startDate: yesterday, endDate: yesterday }).data;
  const lowStock = AiToolsService.getLowStock().data as Array<any>;
  const auditAnomalies = AiToolsService.getAuditAnomalies({ startDate: yesterday, endDate: yesterday }).data;

  const baselineAvg = Number(((baselineSales.revenue || 0) / 7).toFixed(2));
  const yestRev = Number(yesterdayPnl.gross_revenue || 0);
  const revenueDeltaPct = baselineAvg > 0
    ? Number((((yestRev - baselineAvg) / baselineAvg) * 100).toFixed(1))
    : null;

  const anomalies: DailyBriefingResult['anomalies'] = [];
  if (revenueDeltaPct !== null && revenueDeltaPct <= -20 && baselineAvg > 0) {
    anomalies.push({
      type: 'revenue_drop',
      severity: revenueDeltaPct <= -35 ? 'critical' : 'warning',
      message: `Yesterday's revenue (₹${yestRev.toLocaleString('en-IN')}) was ${Math.abs(revenueDeltaPct)}% below your 7-day daily average (₹${baselineAvg.toLocaleString('en-IN')}).`,
    });
  }

  if (lowStock.length > 0) {
    anomalies.push({
      type: 'low_stock',
      severity: lowStock.some((i) => i.current_stock <= 0) ? 'critical' : 'warning',
      message: `${lowStock.length} ingredient(s) are at or below minimum stock levels (${lowStock.slice(0, 3).map((i) => i.name).join(', ')}).`,
    });
  }

  if (auditAnomalies.refund_count > 0 || auditAnomalies.cancelled_order_count > 2 || auditAnomalies.high_discount_order_count > 0) {
    anomalies.push({
      type: 'audit_alert',
      severity: 'warning',
      message: `Yesterday had ${auditAnomalies.refund_count} refund(s), ${auditAnomalies.cancelled_order_count} cancelled order(s), and ${auditAnomalies.high_discount_order_count} high-discount order(s).`,
    });
  }

  const goalsRows = db.prepare(`
    SELECT period_type, metric, target_value
    FROM business_goals
    WHERE (period_type = 'daily' AND period_key = ?)
       OR (period_type = 'monthly' AND period_key = ?)
  `).all(today, today.slice(0, 7)) as Array<{ period_type: string; metric: string; target_value: number }>;

  const goals = goalsRows.map((g) => {
    const actual = g.metric === 'revenue'
      ? Number(todaySales.revenue || 0)
      : g.metric === 'orders'
        ? Number(todaySales.order_count || 0)
        : 0;
    const attainment = g.target_value > 0 ? Number(((actual / g.target_value) * 100).toFixed(1)) : 0;
    return {
      period_type: g.period_type,
      metric: g.metric,
      target_value: Number(g.target_value),
      actual_value: actual,
      attainment_percent: attainment,
    };
  });

  return {
    generated_at: new Date().toISOString(),
    timezone: tz,
    date: today,
    yesterday: {
      date: yesterday,
      order_count: Number(yesterdayPnl.order_count || 0),
      revenue: yestRev,
      net_profit: Number(yesterdayPnl.net_profit || 0),
      gross_margin_percent: Number(yesterdayPnl.gross_margin_percent || 0),
    },
    today_pacing: {
      order_count: Number(todaySales.order_count || 0),
      revenue: Number(todaySales.revenue || 0),
    },
    baseline_7d_avg_revenue: baselineAvg,
    revenue_delta_percent: revenueDeltaPct,
    anomalies,
    top_items_yesterday: topItemsYesterday,
    goals,
  };
}

export interface ProcurementRecommendation {
  ingredient_id: string;
  name: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  daily_burn_rate: number;
  days_of_cover: number | null;
  recommended_order_qty: number;
  estimated_unit_cost: number;
  estimated_line_total: number;
  urgency: 'CRITICAL' | 'HIGH' | 'NORMAL';
}

/**
 * Release 2 (D02-D06): Explodes recent item sales through product_recipes to compute
 * ingredient burn rates, stockout ETAs, and draft purchase quantities.
 */
export function computeSmartProcurementRecommendations(
  db: Database.Database,
  tz: string,
  lookbackDays = 14
): ProcurementRecommendation[] {
  const today = localDateInTimezone(new Date(), tz);
  const startDate = shiftLocalDate(today, -lookbackDays);
  const [startUtc] = dayBoundsInTimezone(startDate, tz);
  const [, endUtc] = dayBoundsInTimezone(today, tz);

  const consumptionRows = db.prepare(`
    SELECT
      pr.ingredient_id,
      COALESCE(SUM(oi.quantity * pr.quantity_required), 0) as total_consumed
    FROM order_items oi
    JOIN orders o ON oi.order_id = o.id
    JOIN product_recipes pr ON pr.product_id = oi.product_id
    WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
    GROUP BY pr.ingredient_id
  `).all(startUtc, endUtc) as Array<{ ingredient_id: string; total_consumed: number }>;

  const consumedMap = new Map<string, number>();
  for (const r of consumptionRows) {
    consumedMap.set(r.ingredient_id, Number(r.total_consumed || 0));
  }

  const ingredients = db.prepare(`
    SELECT id, name, unit, current_stock, minimum_stock, cost_per_unit
    FROM raw_ingredients
    WHERE is_active = 1
    ORDER BY name ASC
  `).all() as Array<{
    id: string;
    name: string;
    unit: string;
    current_stock: number;
    minimum_stock: number;
    cost_per_unit: number;
  }>;

  const recommendations: ProcurementRecommendation[] = [];
  for (const ing of ingredients) {
    const consumed = consumedMap.get(ing.id) || 0;
    const dailyBurn = Number((consumed / Math.max(1, lookbackDays)).toFixed(2));
    const current = Number(ing.current_stock || 0);
    const minimum = Number(ing.minimum_stock || 0);
    const unitCost = Number(ing.cost_per_unit || 0);

    const daysOfCover = dailyBurn > 0 ? Number((Math.max(0, current) / dailyBurn).toFixed(1)) : null;
    const targetSevenDayStock = Math.max(minimum * 2, dailyBurn * 7);
    const deficit = Math.max(0, Math.ceil(targetSevenDayStock - current));

    if (current <= minimum || (daysOfCover !== null && daysOfCover <= 3)) {
      const urgency: ProcurementRecommendation['urgency'] =
        current <= 0 || (daysOfCover !== null && daysOfCover <= 1)
          ? 'CRITICAL'
          : current <= minimum || (daysOfCover !== null && daysOfCover <= 2)
            ? 'HIGH'
            : 'NORMAL';

      if (deficit > 0) {
        recommendations.push({
          ingredient_id: ing.id,
          name: ing.name,
          unit: ing.unit || 'units',
          current_stock: current,
          minimum_stock: minimum,
          daily_burn_rate: dailyBurn,
          days_of_cover: daysOfCover,
          recommended_order_qty: deficit,
          estimated_unit_cost: unitCost,
          estimated_line_total: Number((deficit * unitCost).toFixed(2)),
          urgency,
        });
      }
    }
  }

  const urgencyRank = { CRITICAL: 0, HIGH: 1, NORMAL: 2 };
  return recommendations.sort((a, b) => urgencyRank[a.urgency] - urgencyRank[b.urgency]);
}

export interface CrmSegmentSummary {
  segment: 'Champions' | 'Loyal' | 'At Risk' | 'Hibernating' | 'New';
  customer_count: number;
  avg_spend: number;
  avg_orders: number;
  recommended_action: string;
}

/**
 * Release 2 (G01-G08): Deterministic RFM customer segmentation with zero PII exposure.
 */
export function computeCustomerRfmSegments(db: Database.Database): {
  total_customers: number;
  segments: CrmSegmentSummary[];
} {
  const rows = db.prepare(`
    SELECT
      c.id,
      COUNT(o.id) as order_count,
      COALESCE(SUM(o.total), 0) as total_spend,
      MAX(o.created_at) as last_order_at
    FROM customers c
    LEFT JOIN orders o ON o.customer_id = c.id AND o.status != 'cancelled'
    WHERE c.is_active = 1
    GROUP BY c.id
  `).all() as Array<{ id: string; order_count: number; total_spend: number; last_order_at: string | null }>;

  const nowMs = Date.now();
  const buckets: Record<CrmSegmentSummary['segment'], { count: number; spend: number; orders: number }> = {
    Champions: { count: 0, spend: 0, orders: 0 },
    Loyal: { count: 0, spend: 0, orders: 0 },
    'At Risk': { count: 0, spend: 0, orders: 0 },
    Hibernating: { count: 0, spend: 0, orders: 0 },
    New: { count: 0, spend: 0, orders: 0 },
  };

  for (const r of rows) {
    const orders = Number(r.order_count || 0);
    const spend = Number(r.total_spend || 0);
    const lastMs = r.last_order_at ? Date.parse(r.last_order_at.includes('T') ? r.last_order_at : `${r.last_order_at.replace(' ', 'T')}Z`) : NaN;
    const daysSince = Number.isFinite(lastMs) ? (nowMs - lastMs) / 86400_000 : 999;

    let seg: CrmSegmentSummary['segment'] = 'New';
    if (orders >= 5 && daysSince <= 30) {
      seg = 'Champions';
    } else if (orders >= 3 && daysSince <= 45) {
      seg = 'Loyal';
    } else if (orders >= 2 && daysSince > 45 && daysSince <= 90) {
      seg = 'At Risk';
    } else if (orders >= 1 && daysSince > 90) {
      seg = 'Hibernating';
    }

    buckets[seg].count += 1;
    buckets[seg].spend += spend;
    buckets[seg].orders += orders;
  }

  const actions: Record<CrmSegmentSummary['segment'], string> = {
    Champions: 'Reward with VIP early access or complimentary dessert on next visit.',
    Loyal: 'Offer combo upgrades and referral incentives.',
    'At Risk': 'Send a personalized 15% win-back offer via WhatsApp.',
    Hibernating: 'Run a festival reactivation campaign with limited-time offer.',
    New: 'Follow up with a second-visit welcome discount within 7 days.',
  };

  const segments: CrmSegmentSummary[] = (Object.keys(buckets) as CrmSegmentSummary['segment'][]).map((seg) => {
    const b = buckets[seg];
    return {
      segment: seg,
      customer_count: b.count,
      avg_spend: b.count > 0 ? Number((b.spend / b.count).toFixed(2)) : 0,
      avg_orders: b.count > 0 ? Number((b.orders / b.count).toFixed(1)) : 0,
      recommended_action: actions[seg],
    };
  });

  return { total_customers: rows.length, segments };
}

export interface KitchenEtaSummary {
  active_orders: number;
  active_items: number;
  estimated_wait_mins: number;
  load_level: 'LOW' | 'MODERATE' | 'HIGH';
  stations: Array<{
    station_name: string;
    active_items: number;
    estimated_mins: number;
  }>;
}

/**
 * Release 2 (F04-F16): Computes live KDS backlog and estimated completion time for new orders.
 */
export function computeKitchenStationLoadAndEta(db: Database.Database): KitchenEtaSummary {
  const activeOrdersRow = db.prepare(`
    SELECT COUNT(*) as active_orders
    FROM orders
    WHERE status IN ('pending', 'confirmed', 'preparing', 'in_progress')
  `).get() as { active_orders: number } | undefined;

  const stationRows = db.prepare(`
    SELECT
      COALESCE(c.name, 'Main Kitchen') as station_name,
      COALESCE(SUM(oi.quantity), 0) as active_items
    FROM order_items oi
    JOIN orders o ON oi.order_id = o.id
    LEFT JOIN products p ON oi.product_id = p.id
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE o.status IN ('pending', 'confirmed', 'preparing', 'in_progress')
      AND (oi.voided_at IS NULL)
    GROUP BY station_name
    ORDER BY active_items DESC
  `).all() as Array<{ station_name: string; active_items: number }>;

  const activeOrders = Number(activeOrdersRow?.active_orders || 0);
  const activeItems = stationRows.reduce((acc, s) => acc + Number(s.active_items || 0), 0);
  // Base prep 8 mins + 2.5 mins per active ticket, capped reasonably
  const estimatedWait = activeOrders === 0 ? 10 : Math.min(60, Math.round(8 + activeOrders * 2.5 + activeItems * 0.6));
  const loadLevel: KitchenEtaSummary['load_level'] =
    estimatedWait >= 30 ? 'HIGH' : estimatedWait >= 18 ? 'MODERATE' : 'LOW';

  return {
    active_orders: activeOrders,
    active_items: activeItems,
    estimated_wait_mins: estimatedWait,
    load_level: loadLevel,
    stations: stationRows.map((s) => ({
      station_name: s.station_name,
      active_items: Number(s.active_items || 0),
      estimated_mins: Math.min(45, Math.round(8 + Number(s.active_items || 0) * 1.5)),
    })),
  };
}

export interface InvoiceOcrDraft {
  requires_human_review: true;
  vendor_id: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  total_amount: number | null;
  duplicate_detected: boolean;
  duplicate_po_number: string | null;
  extracted_lines: Array<{ description: string; quantity: number; unit_price: number; total: number }>;
  warnings: string[];
}

/**
 * Release 2 (D16-D18): Extracts structured invoice fields from OCR text into a human-reviewable
 * draft and checks purchase_orders for duplicate invoice numbers. Never auto-posts stock.
 */
export function extractPurchaseInvoiceDraft(
  db: Database.Database,
  rawText: string,
  vendorId?: string | null
): InvoiceOcrDraft {
  const text = String(rawText || '');
  const invMatch = text.match(/(?:invoice\s*(?:no|#|number)?[:\s-]+)([A-Z0-9\-\/]{3,32})/i);
  const dateMatch = text.match(/(\d{4}-\d{2}-\d{2}|\d{2}[\/\-]\d{2}[\/\-]\d{4})/);

  const parseNum = (m: RegExpMatchArray | null): number | null => {
    if (!m?.[1]) return null;
    const val = Number(m[1].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  };

  // Match Grand Total / Net Payable / Total Amount first, avoiding "Subtotal"
  const grandTotalMatch = text.match(/(?:grand\s*total|net\s*payable|invoice\s*total|total\s*amount)\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const standaloneTotalMatch = text.match(/(?:^|\n)\s*total\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const totalAmount = parseNum(grandTotalMatch) ?? parseNum(standaloneTotalMatch);

  const subtotalMatch = text.match(/sub[\s\-]*total\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const explicitSubtotal = parseNum(subtotalMatch);

  // Extract tax: sum CGST + SGST if both present, else IGST, else GST/Tax (skipping percentage numbers like "GST 5%:")
  const cgstMatch = text.match(/\bcgst(?:\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const sgstMatch = text.match(/\bsgst(?:\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const igstMatch = text.match(/\bigst(?:\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const gstMatch = text.match(/\b(?:gst|tax|cgst\+sgst)(?:\s*@?\s*\d+(?:\.\d+)?%)?\s*[:\-]\s*(?:₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i);

  let taxAmount: number | null = null;
  const cgstVal = parseNum(cgstMatch);
  const sgstVal = parseNum(sgstMatch);
  if (cgstVal !== null || sgstVal !== null) {
    taxAmount = Number(((cgstVal ?? 0) + (sgstVal ?? 0)).toFixed(2));
  } else {
    taxAmount = parseNum(igstMatch) ?? parseNum(gstMatch);
  }

  const subtotal = explicitSubtotal !== null
    ? explicitSubtotal
    : (totalAmount !== null && taxAmount !== null ? Number((totalAmount - taxAmount).toFixed(2)) : null);

  // Parse structured line items (e.g. "Basmati Rice | 10 | 90 | 900" or "2x Basmati Rice @ 90 = 180")
  const extractedLines: Array<{ description: string; quantity: number; unit_price: number; total: number }> = [];
  for (const line of text.split(/\r?\n/)) {
    const pipeMatch = line.match(/^\s*([A-Za-z][A-Za-z0-9\s\-]{2,40}?)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*(\d+(?:\.\d+)?)\s*$/);
    if (pipeMatch) {
      extractedLines.push({
        description: pipeMatch[1].trim(),
        quantity: Number(pipeMatch[2]),
        unit_price: Number(pipeMatch[3]),
        total: Number(pipeMatch[4]),
      });
      continue;
    }
    const multMatch = line.match(/^\s*(\d+(?:\.\d+)?)\s*[x×]\s*([A-Za-z][A-Za-z0-9\s\-]{2,40}?)\s*@\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)(?:\s*=\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?))?\s*$/i);
    if (multMatch) {
      const qty = Number(multMatch[1]);
      const unitPrice = Number(multMatch[3]);
      extractedLines.push({
        description: multMatch[2].trim(),
        quantity: qty,
        unit_price: unitPrice,
        total: multMatch[4] ? Number(multMatch[4]) : Number((qty * unitPrice).toFixed(2)),
      });
    }
  }

  const invoiceNumber = invMatch ? invMatch[1].trim() : null;
  const invoiceDate = dateMatch ? dateMatch[1] : null;

  let duplicateDetected = false;
  let duplicatePoNumber: string | null = null;
  if (invoiceNumber) {
    const existing = vendorId
      ? (db.prepare(`SELECT po_number FROM purchase_orders WHERE vendor_id = ? AND invoice_number = ? LIMIT 1`).get(vendorId, invoiceNumber) as { po_number: string } | undefined)
      : (db.prepare(`SELECT po_number FROM purchase_orders WHERE invoice_number = ? LIMIT 1`).get(invoiceNumber) as { po_number: string } | undefined);
    if (existing) {
      duplicateDetected = true;
      duplicatePoNumber = existing.po_number;
    }
  }

  const warnings: string[] = ['Verify all extracted quantities, GST, and totals before posting to stock.'];
  if (!invoiceNumber) warnings.push('Could not reliably detect an invoice number.');
  if (duplicateDetected) warnings.push(`Duplicate invoice detected: already recorded under ${duplicatePoNumber}.`);

  return {
    requires_human_review: true,
    vendor_id: vendorId || null,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    subtotal,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    duplicate_detected: duplicateDetected,
    duplicate_po_number: duplicatePoNumber,
    extracted_lines: extractedLines,
    warnings,
  };
}

export interface StaffShiftBlock {
  window: string;
  avg_orders: number;
  recommended_floor_staff: number;
  recommended_kitchen_staff: number;
  total_recommended: number;
}

/**
 * Release 2 (K01-K04): Recommends objective floor & kitchen headcount per 3-hour shift window
 * from 14-day hourly order velocity in the store timezone.
 */
export function computeStaffDemandRecommendations(
  db: Database.Database,
  tz: string,
  lookbackDays = 14
): { lookback_days: number; blocks: StaffShiftBlock[] } {
  const today = localDateInTimezone(new Date(), tz);
  const startDate = shiftLocalDate(today, -lookbackDays);
  const [startUtc] = dayBoundsInTimezone(startDate, tz);
  const [, endUtc] = dayBoundsInTimezone(today, tz);

  const orders = db.prepare(`
    SELECT created_at
    FROM orders
    WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
  `).all(startUtc, endUtc) as Array<{ created_at: string }>;

  const windows = [
    { label: '08:00–11:00 (Breakfast)', startHour: 8, endHour: 11 },
    { label: '11:00–15:00 (Lunch)', startHour: 11, endHour: 15 },
    { label: '15:00–18:00 (Afternoon)', startHour: 15, endHour: 18 },
    { label: '18:00–23:00 (Dinner)', startHour: 18, endHour: 23 },
  ];
  const counts = new Array(windows.length).fill(0);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false });

  for (const ord of orders) {
    try {
      const utcInstant = new Date(ord.created_at.includes('T') ? ord.created_at : `${ord.created_at.replace(' ', 'T')}Z`);
      const hour = Number(formatter.format(utcInstant)) % 24;
      const idx = windows.findIndex((w) => hour >= w.startHour && hour < w.endHour);
      if (idx >= 0) counts[idx] += 1;
    } catch { }
  }

  const blocks: StaffShiftBlock[] = windows.map((w, idx) => {
    const avgOrders = Number((counts[idx] / Math.max(1, lookbackDays)).toFixed(1));
    const floor = Math.max(1, Math.ceil(avgOrders / 15));
    const kitchen = Math.max(1, Math.ceil(avgOrders / 12));
    return {
      window: w.label,
      avg_orders: avgOrders,
      recommended_floor_staff: floor,
      recommended_kitchen_staff: kitchen,
      total_recommended: floor + kitchen,
    };
  });

  return { lookback_days: lookbackDays, blocks };
}

export interface MarketingCampaignDraft {
  id: string;
  title: string;
  channel: 'whatsapp' | 'email' | 'social';
  target_segment: string;
  message_body: string;
  offer_code: string | null;
  status: 'draft';
  opt_out_count: number;
}

/**
 * Release 3 (I05-I09, I20): Generates an owner-approval-required marketing campaign draft
 * grounded in active top menu items and checks whatsapp_blocklist opt-out counts.
 */
export function generateMarketingCampaignDraft(
  db: Database.Database,
  params: {
    segment?: string;
    target_segment?: string;
    channel: 'whatsapp' | 'email' | 'social';
    occasion?: string;
    offerCode?: string;
  }
): MarketingCampaignDraft {
  const targetSegment = (params.segment || params.target_segment || 'all').trim() || 'all';
  const topProduct = db.prepare(`
    SELECT name, price FROM products WHERE is_active = 1 AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC LIMIT 1
  `).get() as { name: string; price: number } | undefined;

  const blocklistRow = db.prepare(`SELECT COUNT(*) as cnt FROM whatsapp_blocklist`).get() as { cnt: number } | undefined;
  const optOutCount = Number(blocklistRow?.cnt || 0);

  const dishHighlight = topProduct ? `${topProduct.name} (₹${topProduct.price})` : 'our chef specials';
  const occasionLabel = params.occasion?.trim() || 'Weekend Special';
  const offerCode = params.offerCode?.trim() || 'OIU15';
  const title = `${occasionLabel} — ${targetSegment}`;

  const messageBody = params.channel === 'whatsapp'
    ? `Namaste! Celebrate ${occasionLabel} with ${dishHighlight}. Use code ${offerCode} on your next order for 15% off. Reply STOP to opt out.`
    : params.channel === 'email'
      ? `Subject: ${occasionLabel} — A special treat from our kitchen\n\nEnjoy ${dishHighlight} with exclusive savings using code ${offerCode} this week.`
      : `${occasionLabel} is here! Treat yourself to ${dishHighlight} today. Use ${offerCode} when dining in or ordering direct!`;

  const id = crypto.randomUUID();
  const ts = new Date().toISOString();
  db.prepare(`
    INSERT INTO marketing_campaigns (id, title, channel, target_segment, message_body, offer_code, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)
  `).run(id, title, params.channel, targetSegment, messageBody, offerCode, ts, ts);

  return {
    id,
    title,
    channel: params.channel,
    target_segment: targetSegment,
    message_body: messageBody,
    offer_code: offerCode,
    status: 'draft',
    opt_out_count: optOutCount,
  };
}

export interface ActionProposalRecord {
  id: string;
  action_type: 'purchase_draft' | 'menu_availability' | 'marketing_campaign' | 'staff_alert' | 'audit_review';
  title: string;
  summary: string;
  payload_json: string;
  status: string;
}

/**
 * Release 4 (N02-N05, N11): Generates approval-gated operational proposals from live
 * procurement deficits and CRM churn segments. Never executes mutations without approval.
 */
export function generateOperationalProposals(
  db: Database.Database,
  tz: string
): ActionProposalRecord[] {
  const created: ActionProposalRecord[] = [];
  const ts = new Date().toISOString();

  const procurement = computeSmartProcurementRecommendations(db, tz, 14);
  const criticalOrHigh = procurement.filter((p) => p.urgency === 'CRITICAL' || p.urgency === 'HIGH');
  if (criticalOrHigh.length > 0) {
    const id = crypto.randomUUID();
    const title = `Draft Purchase Order for ${criticalOrHigh.length} low-stock ingredient(s)`;
    const summary = `Critical/high-urgency stockouts predicted for: ${criticalOrHigh.slice(0, 3).map((i) => `${i.name} (${i.recommended_order_qty} ${i.unit})`).join(', ')}.`;
    const payloadJson = JSON.stringify({ items: criticalOrHigh.slice(0, 10) });
    db.prepare(`
      INSERT INTO ai_action_proposals (id, action_type, title, summary, payload_json, status, proposed_by, created_at, updated_at)
      VALUES (?, 'purchase_draft', ?, ?, ?, 'proposed', 'ai_engine', ?, ?)
    `).run(id, title, summary, payloadJson, ts, ts);
    created.push({ id, action_type: 'purchase_draft', title, summary, payload_json: payloadJson, status: 'proposed' });
  }

  const rfm = computeCustomerRfmSegments(db);
  const atRisk = rfm.segments.find((s) => s.segment === 'At Risk');
  if (atRisk && atRisk.customer_count > 0) {
    const id = crypto.randomUUID();
    const title = `Prepare Win-Back Campaign for ${atRisk.customer_count} At-Risk Customer(s)`;
    const summary = `${atRisk.customer_count} customer(s) have not ordered in 45–90 days (avg spend ₹${atRisk.avg_spend}).`;
    const payloadJson = JSON.stringify({ segment: 'At Risk', customer_count: atRisk.customer_count, channel: 'whatsapp' });
    db.prepare(`
      INSERT INTO ai_action_proposals (id, action_type, title, summary, payload_json, status, proposed_by, created_at, updated_at)
      VALUES (?, 'marketing_campaign', ?, ?, ?, 'proposed', 'ai_engine', ?, ?)
    `).run(id, title, summary, payloadJson, ts, ts);
    created.push({ id, action_type: 'marketing_campaign', title, summary, payload_json: payloadJson, status: 'proposed' });
  }

  return created;
}

export interface ConversationalOrderMatch {
  matched_items: Array<{ product_id: string; name: string; quantity: number; unit_price: number; line_total: number }>;
  estimated_subtotal: number;
  language: 'en' | 'te' | 'hi';
  human_handoff_needed: boolean;
  reply_text: string;
}

/**
 * Release 3 (H01-H18): Matches natural-language WhatsApp/Voice/Web ordering text
 * against active SQLite products without auto-confirming payment.
 */
export function processConversationalOrderText(
  db: Database.Database,
  rawText: string,
  language: 'en' | 'te' | 'hi' = 'en'
): ConversationalOrderMatch {
  const text = String(rawText || '').toLowerCase();
  const handoffKeywords = ['manager', 'complaint', 'refund', 'wrong order', 'cancel', 'help', 'agent', 'human'];
  const humanHandoff = handoffKeywords.some((k) => text.includes(k));

  const products = db.prepare(`
    SELECT id, name, price
    FROM products
    WHERE is_active = 1 AND deleted_at IS NULL
    ORDER BY sort_order ASC, name ASC
    LIMIT 100
  `).all() as Array<{ id: string; name: string; price: number }>;

  const matched: ConversationalOrderMatch['matched_items'] = [];
  for (const p of products) {
    const pName = p.name.toLowerCase();
    if (text.includes(pName)) {
      const qtyRegex = new RegExp(`(\\d+)\\s*(?:x|pcs|plates|nos)?\\s*${pName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
      const qtyMatch = text.match(qtyRegex);
      const quantity = qtyMatch ? Math.min(20, Math.max(1, Number(qtyMatch[1]))) : 1;
      const unitPrice = Number(p.price || 0);
      matched.push({
        product_id: p.id,
        name: p.name,
        quantity,
        unit_price: unitPrice,
        line_total: Number((quantity * unitPrice).toFixed(2)),
      });
    }
  }

  const subtotal = Number(matched.reduce((s, i) => s + i.line_total, 0).toFixed(2));
  let replyText = '';
  if (humanHandoff) {
    replyText = 'I am connecting you to our restaurant staff right away to assist you personally.';
  } else if (matched.length > 0) {
    const summary = matched.map((m) => `${m.quantity}x ${m.name}`).join(', ');
    replyText = language === 'te'
      ? `మీ ఆర్డర్: ${summary} (మొత్తం ₹${subtotal}). దయచేసి నిర్ధారించండి.`
      : language === 'hi'
        ? `आपका ऑर्डर: ${summary} (कुल ₹${subtotal})। कृपया कन्फर्म करें।`
        : `Got it! I've drafted your order: ${summary} (Subtotal ₹${subtotal}). Reply CONFIRM to place it or add more items.`;
  } else {
    replyText = 'Welcome! Tell me which dishes you would like to order (for example: "2 Chicken Dum Biryani and 2 Butter Naan").';
  }

  return {
    matched_items: matched,
    estimated_subtotal: subtotal,
    language,
    human_handoff_needed: humanHandoff,
    reply_text: replyText,
  };
}

export interface DeliveryIntelligenceSummary {
  available_drivers: number;
  on_delivery_drivers: number;
  pending_delivery_orders: number;
  batching_recommended: boolean;
  recommendation: string;
}

/**
 * Release 2 & 5 (L01-L08): Summarizes live rider capacity, pending delivery load,
 * and dispatch batching recommendations.
 */
export function computeDeliveryDispatchIntelligence(db: Database.Database): DeliveryIntelligenceSummary {
  const driverRows = db.prepare(`
    SELECT status, COUNT(*) as cnt
    FROM delivery_drivers
    WHERE is_active = 1
    GROUP BY status
  `).all() as Array<{ status: string; cnt: number }>;

  let available = 0;
  let onDelivery = 0;
  for (const r of driverRows) {
    if (r.status === 'available') available = Number(r.cnt || 0);
    if (r.status === 'on_delivery') onDelivery = Number(r.cnt || 0);
  }

  const pendingRow = db.prepare(`
    SELECT COUNT(*) as cnt
    FROM orders
    WHERE type = 'delivery' AND status IN ('pending', 'confirmed', 'preparing', 'ready')
  `).get() as { cnt: number } | undefined;

  const pending = Number(pendingRow?.cnt || 0);
  const batchingRecommended = pending >= 3 && available <= 1;

  const recommendation = available === 0 && pending > 0
    ? `${pending} delivery order(s) pending with 0 available riders. Consider batching nearby deliveries or enabling aggregator dispatch.`
    : batchingRecommended
      ? `High delivery queue (${pending} orders, ${available} free rider). Batch nearby orders along the same route.`
      : `Delivery capacity is healthy (${available} available rider(s), ${pending} pending order(s)).`;

  return {
    available_drivers: available,
    on_delivery_drivers: onDelivery,
    pending_delivery_orders: pending,
    batching_recommended: batchingRecommended,
    recommendation,
  };
}
