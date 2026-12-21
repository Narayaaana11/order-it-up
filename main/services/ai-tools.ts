/**
 * AI Copilot Read-Only Analytical Tools (D4)
 *
 * Implements safe, parameterized, read-only tools for the AI Copilot:
 * - sales_summary: Date-bounded sales & order counts in store timezone
 * - top_items: High-volume and high-revenue products with pagination/limits
 * - hourly_sales: Hourly breakdown for a given date in store timezone
 * - payment_split: Payment method breakdown for a date range
 * - audit_anomalies: Recent anti-fraud audit anomalies
 * - low_stock: Ingredients below reorder levels
 * - food_cost_by_item: Recipe vs selling price food cost margins
 *
 * Security Invariants:
 * - Parameterized SQLite queries only (strictly zero string concatenation).
 * - Customer PII (phone, email, names, card data) is strictly excluded/redacted.
 * - Timezone-aware day boundaries using dayBoundsInTimezone.
 */

import { getDatabase, getSettingValue, dayBoundsInTimezone, localDateInTimezone } from '../db';
import Decimal from 'decimal.js';

export function getStoreTimezone(): string {
  return getSettingValue('timezone') || 'Asia/Kolkata';
}

export interface ToolResult {
  tool: string;
  params: Record<string, any>;
  data: any;
}

const ROLE_RESTRICTED_TOOLS: Record<string, ReadonlySet<string>> = {
  cashier: new Set(['pnl_summary', 'audit_anomalies']),
  server: new Set(['pnl_summary', 'audit_anomalies', 'customer_cohorts']),
  kitchen: new Set(['pnl_summary', 'audit_anomalies', 'payment_split', 'customer_cohorts']),
};

/**
 * Check whether a staff role is permitted to execute a given AI analytical tool.
 */
export function isToolAllowedForRole(role: string | undefined, toolName: string): boolean {
  const normalized = (role || '').toLowerCase();
  if (!normalized || normalized === 'owner' || normalized === 'admin' || normalized === 'manager') {
    return true;
  }
  const restricted = ROLE_RESTRICTED_TOOLS[normalized];
  return restricted ? !restricted.has(toolName) : false;
}

export class AiToolsService {
  /**
   * Summarizes sales, order counts, discounts, and taxes for a local date or date range.
   */
  static getSalesSummary(params: { startDate?: string; endDate?: string } = {}): ToolResult {
    const db = getDatabase();
    const tz = getStoreTimezone();
    const today = localDateInTimezone(new Date(), tz);
    const startDate = params.startDate || today;
    const endDate = params.endDate || startDate;

    const [startUtc] = dayBoundsInTimezone(startDate, tz);
    const [, endUtc] = dayBoundsInTimezone(endDate, tz);

    const row = db.prepare(`
      SELECT 
        COUNT(*) as total_orders,
        COALESCE(SUM(subtotal), 0) as subtotal,
        COALESCE(SUM(tax_amount), 0) as total_tax,
        COALESCE(SUM(discount_amount), 0) as total_discount,
        COALESCE(SUM(total), 0) as total_revenue
      FROM orders
      WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
    `).get(startUtc, endUtc) as any;

    return {
      tool: 'sales_summary',
      params: { startDate, endDate, timezone: tz },
      data: {
        order_count: Number(row.total_orders || 0),
        subtotal: Number(row.subtotal || 0),
        tax: Number(row.total_tax || 0),
        discount: Number(row.total_discount || 0),
        revenue: Number(row.total_revenue || 0),
      },
    };
  }

  /**
   * Retrieves top selling items by volume and revenue for a date range.
   */
  static getTopItems(params: { limit?: number; startDate?: string; endDate?: string } = {}): ToolResult {
    const db = getDatabase();
    const tz = getStoreTimezone();
    const today = localDateInTimezone(new Date(), tz);
    const startDate = params.startDate || today;
    const endDate = params.endDate || startDate;
    const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 50);

    const [startUtc] = dayBoundsInTimezone(startDate, tz);
    const [, endUtc] = dayBoundsInTimezone(endDate, tz);

    const rows = db.prepare(`
      SELECT 
        oi.product_name,
        SUM(oi.quantity) as quantity_sold,
        SUM(oi.total) as total_revenue
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
      GROUP BY oi.product_name
      ORDER BY quantity_sold DESC, total_revenue DESC
      LIMIT ?
    `).all(startUtc, endUtc, limit) as any[];

    return {
      tool: 'top_items',
      params: { limit, startDate, endDate, timezone: tz },
      data: rows.map((r) => ({
        product_name: r.product_name,
        quantity: Number(r.quantity_sold || 0),
        revenue: Number(r.total_revenue || 0),
      })),
    };
  }

  /**
   * Hourly sales distribution for a specific day in the store timezone.
   */
  static getHourlySales(params: { date?: string } = {}): ToolResult {
    const db = getDatabase();
    const tz = getStoreTimezone();
    const targetDate = params.date || localDateInTimezone(new Date(), tz);
    const [startUtc, endUtc] = dayBoundsInTimezone(targetDate, tz);

    const orders = db.prepare(`
      SELECT created_at, total
      FROM orders
      WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
    `).all(startUtc, endUtc) as any[];

    // Bucket into 24 local hours
    const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => ({
      hour: `${String(hour).padStart(2, '0')}:00`,
      order_count: 0,
      revenue: 0,
    }));

    for (const ord of orders) {
      try {
        const utcInstant = new Date(ord.created_at.includes('T') ? ord.created_at : `${ord.created_at.replace(' ', 'T')}Z`);
        const formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          hour: 'numeric',
          hour12: false,
        });
        const hour = Number(formatter.format(utcInstant)) % 24;
        hourlyBuckets[hour].order_count += 1;
        hourlyBuckets[hour].revenue = new Decimal(hourlyBuckets[hour].revenue)
          .plus(ord.total || 0)
          .toNumber();
      } catch { }
    }

    return {
      tool: 'hourly_sales',
      params: { date: targetDate, timezone: tz },
      data: hourlyBuckets.filter((h) => h.order_count > 0),
    };
  }

  /**
   * Payment split across methods for a date range.
   */
  static getPaymentSplit(params: { startDate?: string; endDate?: string } = {}): ToolResult {
    const db = getDatabase();
    const tz = getStoreTimezone();
    const today = localDateInTimezone(new Date(), tz);
    const startDate = params.startDate || today;
    const endDate = params.endDate || startDate;
    const [startUtc] = dayBoundsInTimezone(startDate, tz);
    const [, endUtc] = dayBoundsInTimezone(endDate, tz);

    const bills = db.prepare(`
      SELECT b.paid_amount, b.payment_details
      FROM bills b
      JOIN orders o ON o.id = b.order_id
      WHERE COALESCE(b.paid_at, b.updated_at, b.created_at) >= ?
        AND COALESCE(b.paid_at, b.updated_at, b.created_at) < ?
        AND o.status != 'cancelled'
        AND b.payment_status IN ('paid', 'partial')
        AND COALESCE(b.paid_amount, 0) > 0
    `).all(startUtc, endUtc) as Array<{ paid_amount: number; payment_details: string | null }>;

    const methodMap = new Map<string, { transactions: number; amount: number }>();
    const addMethod = (methodRaw: unknown, amountRaw: unknown) => {
      const amount = Number(amountRaw || 0);
      if (!Number.isFinite(amount) || amount <= 0) return;
      const method = String(methodRaw || 'other').trim().toLowerCase() || 'other';
      const cur = methodMap.get(method) || { transactions: 0, amount: 0 };
      cur.transactions += 1;
      cur.amount = Number((cur.amount + amount).toFixed(2));
      methodMap.set(method, cur);
    };

    for (const bill of bills) {
      const paid = Number(bill.paid_amount || 0);
      let parsedList: any[] = [];
      if (bill.payment_details) {
        try {
          const parsed = JSON.parse(bill.payment_details);
          parsedList = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
        } catch {
          parsedList = [];
        }
      }

      if (parsedList.length > 0) {
        let recordedSum = 0;
        for (const entry of parsedList) {
          if (!entry || typeof entry !== 'object') continue;
          const m = entry.custom_method_name || entry.method || entry.payment_method || 'other';
          const amt = Number(entry.amount ?? (parsedList.length === 1 ? paid : 0));
          if (Number.isFinite(amt) && amt > 0) {
            addMethod(m, amt);
            recordedSum += amt;
          }
        }
        if (recordedSum === 0 && paid > 0) {
          addMethod('other', paid);
        }
      } else {
        addMethod('other', paid);
      }
    }

    const data = Array.from(methodMap.entries())
      .map(([method, stats]) => ({
        method,
        transactions: stats.transactions,
        amount: stats.amount,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      tool: 'payment_split',
      params: { startDate, endDate, timezone: tz },
      data,
    };
  }

  /**
   * Low stock alerts based on inventory ingredient levels.
   */
  static getLowStock(): ToolResult {
    const db = getDatabase();
    const rows = db.prepare(`
      SELECT 
        name,
        current_stock,
        minimum_stock,
        unit
      FROM raw_ingredients
      WHERE is_active = 1 AND current_stock <= minimum_stock
      ORDER BY (current_stock - minimum_stock) ASC
      LIMIT 20
    `).all() as any[];

    return {
      tool: 'low_stock',
      params: {},
      data: rows.map((r) => ({
        name: r.name,
        current_stock: Number(r.current_stock || 0),
        minimum_stock: Number(r.minimum_stock || 0),
        unit: r.unit,
      })),
    };
  }

  /**
   * Food cost calculation by item based on recipes and active purchase order/ingredient costs.
   */
  static getFoodCostByItem(params: { limit?: number } = {}): ToolResult {
    const db = getDatabase();
    const limit = Math.min(Math.max(Number(params.limit) || 10, 1), 50);

    const rows = db.prepare(`
      SELECT 
        p.id as product_id,
        p.name as product_name,
        p.price as selling_price,
        COALESCE(SUM(pr.quantity_required * ri.cost_per_unit), 0) as ingredient_cost
      FROM products p
      LEFT JOIN product_recipes pr ON pr.product_id = p.id
      LEFT JOIN raw_ingredients ri ON pr.ingredient_id = ri.id
      WHERE p.is_active = 1 AND p.deleted_at IS NULL
      GROUP BY p.id
      HAVING ingredient_cost > 0
      ORDER BY ingredient_cost DESC
      LIMIT ?
    `).all(limit) as any[];

    return {
      tool: 'food_cost_by_item',
      params: { limit },
      data: rows.map((r) => {
        const cost = Number(r.ingredient_cost || 0);
        const price = Number(r.selling_price || 0);
        const foodCostPct = price > 0 ? Number(((cost / price) * 100).toFixed(1)) : 0;
        return {
          product_name: r.product_name,
          selling_price: price,
          ingredient_cost: cost,
          food_cost_percent: foodCostPct,
        };
      }),
    };
  }

  /**
   * Summarizes revenue, estimated recipe COGS, recorded expenses, and net profit for a date range.
   */
  static getPnlSummary(params: { startDate?: string; endDate?: string } = {}): ToolResult {
    const db = getDatabase();
    const tz = getStoreTimezone();
    const today = localDateInTimezone(new Date(), tz);
    const startDate = params.startDate || today;
    const endDate = params.endDate || startDate;
    const [startUtc] = dayBoundsInTimezone(startDate, tz);
    const [, endUtc] = dayBoundsInTimezone(endDate, tz);

    const salesRow = db.prepare(`
      SELECT
        COUNT(*) as order_count,
        COALESCE(SUM(subtotal), 0) as net_sales,
        COALESCE(SUM(tax_amount), 0) as tax_collected,
        COALESCE(SUM(discount_amount), 0) as discounts,
        COALESCE(SUM(total), 0) as gross_revenue
      FROM orders
      WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
    `).get(startUtc, endUtc) as any;

    const cogsRow = db.prepare(`
      SELECT COALESCE(SUM(oi.quantity * pr.quantity_required * ri.cost_per_unit), 0) as recipe_cogs
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      JOIN product_recipes pr ON pr.product_id = oi.product_id
      JOIN raw_ingredients ri ON pr.ingredient_id = ri.id
      WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
    `).get(startUtc, endUtc) as any;

    const expenseRow = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total_expenses
      FROM expenses
      WHERE expense_date >= ? AND expense_date <= ?
    `).get(startDate, endDate) as any;

    const netSales = new Decimal(salesRow?.net_sales || 0);
    const cogs = new Decimal(cogsRow?.recipe_cogs || 0);
    const expenses = new Decimal(expenseRow?.total_expenses || 0);
    const grossProfit = netSales.minus(cogs);
    const netProfit = grossProfit.minus(expenses);
    const grossMarginPct = netSales.gt(0) ? Number(grossProfit.div(netSales).times(100).toFixed(1)) : 0;

    return {
      tool: 'pnl_summary',
      params: { startDate, endDate, timezone: tz },
      data: {
        order_count: Number(salesRow?.order_count || 0),
        gross_revenue: Number(salesRow?.gross_revenue || 0),
        net_sales: netSales.toNumber(),
        tax_collected: Number(salesRow?.tax_collected || 0),
        discounts: Number(salesRow?.discounts || 0),
        estimated_cogs: Number(cogs.toFixed(2)),
        recorded_expenses: Number(expenses.toFixed(2)),
        gross_profit: Number(grossProfit.toFixed(2)),
        net_profit: Number(netProfit.toFixed(2)),
        gross_margin_percent: grossMarginPct,
      },
    };
  }

  /**
   * Summarizes refunds, cancelled/voided orders, high-discount orders, and critical audit events without PII.
   */
  static getAuditAnomalies(params: { startDate?: string; endDate?: string } = {}): ToolResult {
    const db = getDatabase();
    const tz = getStoreTimezone();
    const today = localDateInTimezone(new Date(), tz);
    const startDate = params.startDate || today;
    const endDate = params.endDate || startDate;
    const [startUtc] = dayBoundsInTimezone(startDate, tz);
    const [, endUtc] = dayBoundsInTimezone(endDate, tz);

    const refundRow = db.prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(amount_cents), 0) / 100.0 as total_amount
      FROM refunds
      WHERE created_at >= ? AND created_at < ?
    `).get(startUtc, endUtc) as any;

    const cancelledRow = db.prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as total_amount
      FROM orders
      WHERE created_at >= ? AND created_at < ? AND status = 'cancelled'
    `).get(startUtc, endUtc) as any;

    const highDiscountRow = db.prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(discount_amount), 0) as total_discount
      FROM orders
      WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
        AND subtotal > 0 AND (discount_amount / subtotal) >= 0.25
    `).get(startUtc, endUtc) as any;

    const auditAlerts = db.prepare(`
      SELECT action, entity_type, severity, COUNT(*) as occurrences
      FROM audit_log
      WHERE ts >= ? AND ts < ? AND severity IN ('warn', 'warning', 'error', 'critical')
      GROUP BY action, entity_type, severity
      ORDER BY occurrences DESC
      LIMIT 10
    `).all(startUtc, endUtc) as any[];

    return {
      tool: 'audit_anomalies',
      params: { startDate, endDate, timezone: tz },
      data: {
        refund_count: Number(refundRow?.count || 0),
        refund_amount: Number(refundRow?.total_amount || 0),
        cancelled_order_count: Number(cancelledRow?.count || 0),
        cancelled_order_amount: Number(cancelledRow?.total_amount || 0),
        high_discount_order_count: Number(highDiscountRow?.count || 0),
        high_discount_amount: Number(highDiscountRow?.total_discount || 0),
        flagged_audit_events: auditAlerts.map((a) => ({
          action: a.action,
          entity_type: a.entity_type,
          severity: a.severity,
          occurrences: Number(a.occurrences || 0),
        })),
      },
    };
  }

  /**
   * Aggregated customer cohort metrics (total, repeat, and average spend) with zero PII.
   */
  static getCustomerCohortSummary(): ToolResult {
    const db = getDatabase();
    const cohortRow = db.prepare(`
      SELECT
        COUNT(*) as total_customers,
        SUM(CASE WHEN visit_count >= 2 THEN 1 ELSE 0 END) as repeat_customers,
        COALESCE(AVG(total_spent), 0) as avg_lifetime_spend
      FROM (
        SELECT
          c.id,
          COUNT(o.id) as visit_count,
          COALESCE(SUM(o.total), 0) as total_spent
        FROM customers c
        LEFT JOIN orders o ON o.customer_id = c.id AND o.status != 'cancelled'
        WHERE c.is_active = 1
        GROUP BY c.id
      )
    `).get() as any;

    const loyaltyRow = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total_loyalty_balance
      FROM loyalty_ledger
    `).get() as any;

    const total = Number(cohortRow?.total_customers || 0);
    const repeat = Number(cohortRow?.repeat_customers || 0);

    return {
      tool: 'customer_cohorts',
      params: {},
      data: {
        total_customers: total,
        repeat_customers: repeat,
        repeat_rate_percent: total > 0 ? Number(((repeat / total) * 100).toFixed(1)) : 0,
        avg_lifetime_spend: Number(Number(cohortRow?.avg_lifetime_spend || 0).toFixed(2)),
        total_loyalty_balance: Number(Number(loyaltyRow?.total_loyalty_balance || 0).toFixed(2)),
      },
    };
  }

  /**
   * Execute an analytical tool by name safely.
   */
  static execute(toolName: string, params: Record<string, any> = {}, role?: string): ToolResult {
    if (!isToolAllowedForRole(role, toolName)) {
      throw Object.assign(new Error(`Role "${role}" is not permitted to access "${toolName}"`), { statusCode: 403 });
    }
    const normalizedParams: Record<string, any> = {
      ...params,
      startDate: params.startDate ?? params.start_date,
      endDate: params.endDate ?? params.end_date,
    };
    switch (toolName) {
      case 'sales_summary':
        return this.getSalesSummary(normalizedParams);
      case 'top_items':
        return this.getTopItems(normalizedParams);
      case 'hourly_sales':
        return this.getHourlySales(normalizedParams);
      case 'payment_split':
        return this.getPaymentSplit(normalizedParams);
      case 'low_stock':
        return this.getLowStock();
      case 'food_cost_by_item':
        return this.getFoodCostByItem(normalizedParams);
      case 'pnl_summary':
        return this.getPnlSummary(normalizedParams);
      case 'audit_anomalies':
        return this.getAuditAnomalies(normalizedParams);
      case 'customer_cohorts':
        return this.getCustomerCohortSummary();
      default:
        throw Object.assign(new Error(`Unknown tool "${toolName}"`), { statusCode: 400 });
    }
  }
}
