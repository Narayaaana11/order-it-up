import { Env } from './pairing';
import { getAuthorizedBranchIds, isOrgAccountant, isOrgOwnerOrAdmin, UserMembership } from '../rbac';
import {
  getCachedJson,
  getReportVersion,
  putCachedJson,
  REPORT_CACHE_TTL_SECONDS,
  reportCacheKey,
  withInFlightDedup,
} from '../edge-cache';

type Branch = { id: string };
type DateRange = { start: string; end: string; startDate: string; endDate: string };

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function localMidnightUtc(date: string, timeZone: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const target = Date.UTC(year, month - 1, day);
  let candidate = target;
  for (let i = 0; i < 3; i += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(candidate));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
    candidate += target - represented;
  }
  return new Date(candidate).toISOString();
}

async function getAuthorizedBranches(
  env: Env,
  orgId: string,
  memberships: UserMembership[],
  requestedBranchId?: string | null,
): Promise<Branch[] | null> {
  const organizationWide = isOrgOwnerOrAdmin(memberships) || isOrgAccountant(memberships) || memberships.some((membership) =>
    membership.status === 'active' && membership.role === 'manager' && membership.restaurant_id === null && membership.branch_id === null
  );
  const effectiveMemberships: UserMembership[] = organizationWide
    ? [{ id: 'org-wide', organization_id: orgId, user_id: '', restaurant_id: null, branch_id: null, role: 'owner', status: 'active' }]
    : memberships;
  const ids = await getAuthorizedBranchIds(
    env.DB,
    orgId,
    effectiveMemberships,
    requestedBranchId,
    ['owner', 'manager', 'accountant'],
  );
  if (requestedBranchId && ids.length === 0) return null;
  return ids.map((id) => ({ id }));
}

function branchClause(branches: Branch[], alias = ''): { sql: string; values: string[] } {
  return { sql: `${alias ? `${alias}.` : ''}branch_id IN (${branches.map(() => '?').join(', ')})`, values: branches.map((branch) => branch.id) };
}

async function readTimeZone(env: Env, orgId: string): Promise<string> {
  const tzKey = `org:tz:${orgId}`;
  const cachedTz = await getCachedJson<{ tz: string }>(env, tzKey);
  if (cachedTz?.tz) return cachedTz.tz;
  const row = await env.DB.prepare('SELECT timezone FROM organizations WHERE id = ?').bind(orgId).first<{ timezone: string }>();
  const zone = row?.timezone || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    await putCachedJson(env, tzKey, { tz: zone }, 300);
    return zone;
  } catch {
    return 'UTC';
  }
}

function parseRange(url: URL, zone: string): DateRange | null {
  const startDate = url.searchParams.get('start_date') || url.searchParams.get('date') || new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const endDate = url.searchParams.get('end_date') || startDate;
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) return null;
  return { startDate, endDate, start: localMidnightUtc(startDate, zone), end: localMidnightUtc(shiftDate(endDate, 1), zone) };
}

function boundedLimit(value: string | null, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), 100) : fallback;
}

function summarizeMethods(rows: Array<{ method: string; count: number; total: number }>) {
  return rows.map((row) => ({ method: row.method, count: Number(row.count), total: Number(row.total) }));
}

export async function handleDashboardReport(
  request: Request,
  env: Env,
  orgId: string,
  memberships: UserMembership[],
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api(?=\/reports\/)/, '');
  const owner = isOrgOwnerOrAdmin(memberships) || memberships.some((membership) => membership.role === 'owner' && membership.status === 'active');
  const manager = memberships.some((membership) => membership.role === 'manager');
  const accountant = memberships.some((membership) => membership.role === 'accountant' && membership.status === 'active');
  if (!owner && !manager && !accountant) {
    return Response.json({ error: 'Forbidden: owner, manager, or accountant membership required' }, { status: 403 });
  }

  const [branches, zone, reportVer] = await Promise.all([
    getAuthorizedBranches(env, orgId, memberships, url.searchParams.get('branch_id')),
    readTimeZone(env, orgId),
    getReportVersion(env, orgId),
  ]);
  if (branches === null) return Response.json({ error: 'Forbidden: branch is outside your authorized scope' }, { status: 403 });
  if (branches.length === 0) return Response.json({ error: 'No authorized branches are available for reporting' }, { status: 403 });
  const scope = branchClause(branches);
  const range = parseRange(url, zone);
  if (!range) return Response.json({ error: 'Invalid date range; use YYYY-MM-DD with start_date on or before end_date' }, { status: 400 });
  const orderFilter = `organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND ordered_at < ? AND status != 'cancelled'`;
  const orderParams = [orgId, ...scope.values, range.start, range.end];
  const branchScopeKey = branches.map((b) => b.id).sort().join(',');

  const cachedReport = async <T>(cacheId: string, loader: () => Promise<T>): Promise<Response> => {
    const key = reportCacheKey(orgId, reportVer, `${path}:${branchScopeKey}:${cacheId}`);
    const hit = await getCachedJson<T>(env, key);
    if (hit) {
      return Response.json(hit, { headers: { 'X-Cache': 'HIT' } });
    }
    const fresh = await withInFlightDedup(key, async () => {
      const data = await loader();
      await putCachedJson(env, key, data, REPORT_CACHE_TTL_SECONDS);
      return data;
    });
    return Response.json(fresh, { headers: { 'X-Cache': 'MISS' } });
  };

  if (path === '/reports/dashboard-bundle') {
    const periodMode = url.searchParams.get('period_mode') === 'month' ? 'month' : 'day';
    const isToday = url.searchParams.get('is_today') !== 'false';
    const daysParam = Number(url.searchParams.get('days'));
    const days = Number.isInteger(daysParam) ? Math.min(Math.max(daysParam, 1), 365) : 30;
    const recentStart = url.searchParams.get('recent_start_date') || range.startDate;
    const recentEnd = url.searchParams.get('recent_end_date') || range.endDate;
    const recentRange = validDate(recentStart) && validDate(recentEnd) && recentStart <= recentEnd
      ? { start: localMidnightUtc(recentStart, zone), end: localMidnightUtc(shiftDate(recentEnd, 1), zone) }
      : { start: range.start, end: range.end };

    return cachedReport(`bundle:${periodMode}:${isToday}:${range.startDate}:${range.endDate}:${days}`, async () => {
      const refundScope = branchClause(branches, 'p');
      const insightsStart = localMidnightUtc(shiftDate(range.endDate, -days), zone);
      const dayStart = localMidnightUtc(recentStart, zone);
      const dayEnd = localMidnightUtc(shiftDate(recentStart, 1), zone);
      const dayOrderFilter = `organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND ordered_at < ? AND status != 'cancelled'`;
      const dayOrderParams = [orgId, ...scope.values, dayStart, dayEnd];

      const [
        sales, activity, tables, turns, methods,
        collections, methodRows, refundRows, paidOrdersWithoutLedger, paidOrderMethods, unpaidOrders,
        topProdRows, recentOrderRows,
        staffRows, categoryRows, prep, timeRows, revenue,
      ] = await Promise.all([
        periodMode === 'month' ? Promise.resolve(null) : env.DB.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed', 'refunded')`).bind(orgId, ...scope.values, dayStart, dayEnd).first<{ total: number }>(),
        periodMode === 'month' || !isToday ? Promise.resolve(null) : env.DB.prepare(`SELECT SUM(CASE WHEN status IN ('pending','preparing','active') THEN 1 ELSE 0 END) AS running, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, COUNT(*) AS total FROM synced_orders WHERE ${dayOrderFilter} AND status IN ('pending','preparing','active')`).bind(...dayOrderParams).first<{ running: number; pending: number; total: number }>(),
        periodMode === 'month' || !isToday ? Promise.resolve(null) : env.DB.prepare(`SELECT COUNT(*) AS count FROM dining_tables WHERE organization_id = ? AND ${scope.sql} AND status = 'occupied' AND is_active = 1`).bind(orgId, ...scope.values).first<{ count: number }>(),
        periodMode === 'month' || !isToday ? Promise.resolve(null) : env.DB.prepare(`SELECT AVG((julianday(completed_at) - julianday(ordered_at)) * 1440) AS avg_minutes, COUNT(*) AS count FROM synced_orders WHERE ${dayOrderFilter} AND order_type = 'dine_in' AND status = 'completed' AND completed_at IS NOT NULL AND completed_at >= ordered_at`).bind(...dayOrderParams).first<{ avg_minutes: number | null; count: number }>(),
        periodMode === 'month' ? Promise.resolve({ results: [] }) : env.DB.prepare(`SELECT payment_method AS method, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed','refunded') AND amount > 0 GROUP BY payment_method ORDER BY total DESC`).bind(orgId, ...scope.values, dayStart, dayEnd).all<{ method: string; count: number; total: number }>(),
        env.DB.prepare(`SELECT COUNT(DISTINCT CASE WHEN amount > 0 AND parent_payment_id IS NULL THEN order_id END) AS bill_count, COUNT(CASE WHEN amount < 0 AND parent_payment_id IS NOT NULL THEN 1 END) AS refund_count, COALESCE(SUM(CASE WHEN amount > 0 AND parent_payment_id IS NULL THEN amount ELSE 0 END), 0) AS gross_collected, COALESCE(SUM(CASE WHEN amount < 0 AND parent_payment_id IS NOT NULL THEN -amount ELSE 0 END), 0) AS refunded FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed','refunded')`).bind(orgId, ...scope.values, range.start, range.end).first<{ bill_count: number; refund_count: number; gross_collected: number; refunded: number }>(),
        env.DB.prepare(`SELECT payment_method AS method, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND amount > 0 AND parent_payment_id IS NULL AND status IN ('completed','refunded') GROUP BY payment_method ORDER BY total DESC`).bind(orgId, ...scope.values, range.start, range.end).all<{ method: string; count: number; total: number }>(),
        env.DB.prepare(`SELECT p.id, p.amount, p.payment_method AS method, p.refund_reason AS reason, p.created_at, p.parent_payment_id, p.order_id, p.cashier_name, o.order_number, original.created_at AS paid_at FROM customer_payments p JOIN synced_orders o ON o.id = p.order_id LEFT JOIN customer_payments original ON original.id = p.parent_payment_id WHERE p.organization_id = ? AND ${refundScope.sql} AND p.created_at >= ? AND p.created_at < ? AND p.amount < 0 AND p.parent_payment_id IS NOT NULL ORDER BY p.created_at DESC LIMIT 50`).bind(orgId, ...refundScope.values, range.start, range.end).all<any>(),
        env.DB.prepare(`SELECT COUNT(*) AS bill_count, COALESCE(SUM(grand_total), 0) AS gross_collected FROM synced_orders WHERE ${orderFilter} AND payment_status = 'paid' AND NOT EXISTS (SELECT 1 FROM customer_payments cp WHERE cp.order_id = synced_orders.id AND cp.status IN ('completed','refunded'))`).bind(...orderParams).first<{ bill_count: number; gross_collected: number }>(),
        env.DB.prepare(`SELECT COALESCE(NULLIF(payment_method, ''), 'upi') AS method, COUNT(*) AS count, COALESCE(SUM(grand_total), 0) AS total FROM synced_orders WHERE ${orderFilter} AND payment_status = 'paid' AND NOT EXISTS (SELECT 1 FROM customer_payments cp WHERE cp.order_id = synced_orders.id AND cp.status IN ('completed','refunded')) GROUP BY method`).bind(...orderParams).all<{ method: string; count: number; total: number }>(),
        env.DB.prepare(`SELECT COUNT(*) AS unpaid_count, COALESCE(SUM(grand_total), 0) AS unpaid_total FROM synced_orders WHERE ${orderFilter} AND payment_status IN ('unpaid', 'partial')`).bind(...orderParams).first<{ unpaid_count: number; unpaid_total: number }>(),
        env.DB.prepare(`SELECT MAX(i.product_id) AS product_id, i.product_name, SUM(i.quantity) AS total_quantity, SUM(i.subtotal) AS total_revenue, COUNT(DISTINCT i.order_id) AS order_count FROM synced_order_items i JOIN synced_orders o ON o.id = i.order_id WHERE o.organization_id = ? AND o.${scope.sql} AND o.ordered_at >= ? AND o.ordered_at < ? AND o.status != 'cancelled' GROUP BY i.product_name ORDER BY total_quantity DESC, total_revenue DESC LIMIT 5`).bind(orgId, ...scope.values, range.start, range.end).all(),
        env.DB.prepare(`SELECT id, order_number, status, grand_total AS total, customer_name, table_number AS table_name, ordered_at AS created_at FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND ordered_at < ? AND status != 'cancelled' ORDER BY ordered_at DESC LIMIT 6`).bind(orgId, ...scope.values, recentRange.start, recentRange.end).all(),
        env.DB.prepare(`SELECT created_by_user_id AS user_id, COALESCE(created_by_name, 'Staff') AS name, 'staff' AS role, SUM(grand_total) AS revenue, COUNT(*) AS orderCount FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND status != 'cancelled' AND created_by_user_id IS NOT NULL GROUP BY created_by_user_id, created_by_name ORDER BY revenue DESC LIMIT 5`).bind(orgId, ...scope.values, insightsStart).all(),
        env.DB.prepare(`SELECT c.id AS category_id, COALESCE(c.name, 'Uncategorized') AS name, SUM(i.quantity) AS quantity, SUM(i.subtotal) AS revenue FROM synced_order_items i JOIN synced_orders o ON o.id = i.order_id LEFT JOIN master_products p ON p.id = i.product_id LEFT JOIN master_categories c ON c.id = p.category_id WHERE o.organization_id = ? AND o.${scope.sql} AND o.ordered_at >= ? AND o.status != 'cancelled' GROUP BY c.id, c.name ORDER BY revenue DESC LIMIT 5`).bind(orgId, ...scope.values, insightsStart).all(),
        env.DB.prepare(`SELECT AVG((julianday(ready_at) - julianday(started_at)) * 1440) AS avg_minutes, COUNT(*) AS count FROM kitchen_tickets WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND started_at IS NOT NULL AND ready_at IS NOT NULL AND status != 'cancelled'`).bind(orgId, ...scope.values, insightsStart).first<{ avg_minutes: number | null; count: number }>(),
        env.DB.prepare(`SELECT ordered_at FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND status != 'cancelled' ORDER BY ordered_at DESC LIMIT 5000`).bind(orgId, ...scope.values, insightsStart).all<{ ordered_at: string }>(),
        env.DB.prepare(`SELECT COUNT(DISTINCT CASE WHEN amount > 0 AND parent_payment_id IS NULL THEN order_id END) AS bills, COALESCE(SUM(amount), 0) AS net FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND status IN ('completed','refunded')`).bind(orgId, ...scope.values, insightsStart).first<{ bills: number; net: number }>(),
      ]);

      const paymentMethods = summarizeMethods(methods.results || []);
      let stats: Record<string, unknown> | null = null;
      let summary: Record<string, unknown> | null = null;
      if (periodMode !== 'month' && isToday) {
        stats = {
          sales: Number(sales?.total || 0),
          runningOrders: Number(activity?.running || 0),
          pendingOrders: Number(activity?.pending || 0),
          tablesOccupied: Number(tables?.count || 0),
          avgTableTurnMinutes: turns?.count && turns.avg_minutes != null ? Math.round(turns.avg_minutes) : null,
          paymentMethods,
        };
      } else if (periodMode !== 'month') {
        const branchFilter = branchClause(branches, 'o');
        const [dayOrders, dayBills, newCustomers] = await Promise.all([
          env.DB.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(grand_total), 0) AS total FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND ordered_at < ?`).bind(orgId, ...scope.values, dayStart, dayEnd).first<{ count: number; total: number }>(),
          env.DB.prepare(`SELECT COUNT(DISTINCT order_id) AS count, COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS total, COALESCE(SUM(amount), 0) AS collected FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed','refunded')`).bind(orgId, ...scope.values, dayStart, dayEnd).first<{ count: number; total: number; collected: number }>(),
          env.DB.prepare(`SELECT COUNT(DISTINCT c.id) AS count FROM customers c WHERE c.organization_id = ? AND c.created_at >= ? AND c.created_at < ? AND EXISTS (SELECT 1 FROM synced_orders o WHERE o.organization_id = c.organization_id AND o.customer_phone = c.phone AND ${branchFilter.sql})`).bind(orgId, dayStart, dayEnd, ...branchFilter.values).first<{ count: number }>(),
        ]);
        summary = { date: recentStart, orders: { count: Number(dayOrders?.count || 0), total: Number(dayOrders?.total || 0) }, bills: { count: Number(dayBills?.count || 0), total: Number(dayBills?.total || 0), collected: Number(dayBills?.collected || 0) }, customers: { new: Number(newCustomers?.count || 0) }, paymentMethods };
      }

      const gross = Number(collections?.gross_collected || 0) + Number(paidOrdersWithoutLedger?.gross_collected || 0);
      const refunded = Number(collections?.refunded || 0);
      const billCount = Number(collections?.bill_count || 0) + Number(paidOrdersWithoutLedger?.bill_count || 0);
      const mergedMethodMap = new Map<string, { method: string; count: number; total: number }>();
      for (const row of [...(methodRows.results || []), ...(paidOrderMethods.results || [])]) {
        const key = (row.method || 'unknown').toLowerCase();
        const existing = mergedMethodMap.get(key) || { method: key, count: 0, total: 0 };
        existing.count += Number(row.count || 0);
        existing.total += Number(row.total || 0);
        mergedMethodMap.set(key, existing);
      }
      const mergedMethods = Array.from(mergedMethodMap.values()).sort((a, b) => b.total - a.total);
      const refunds = (refundRows.results || []).map((row) => ({ id: row.id, amount: Math.abs(Number(row.amount)), method: row.method, reason: row.reason, created_at: row.created_at, bill_number: `PAY-${row.parent_payment_id || row.id}`, paid_at: row.paid_at || '', order_number: row.order_number, approved_by_name: row.cashier_name || 'Unknown' }));

      const hours = Array.from({ length: 24 }, () => 0);
      const weekdays = Array.from({ length: 7 }, () => 0);
      const dtf = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
      for (const row of timeRows.results || []) {
        const instant = new Date(row.ordered_at);
        const parts = dtf.formatToParts(instant);
        const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
        const weekdayIndex = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(values.weekday);
        const hour = Number(values.hour);
        if (weekdayIndex >= 0) weekdays[weekdayIndex] += 1;
        if (Number.isInteger(hour) && hour >= 0 && hour < 24) hours[hour] += 1;
      }
      const extreme = (values: number[], max: boolean, nonZeroOnly: boolean) => {
        let index = -1;
        values.forEach((count, current) => { if ((!nonZeroOnly || count > 0) && (index < 0 || (max ? count > values[index] : count < values[index]))) index = current; });
        return index < 0 ? null : { index, count: values[index] };
      };
      const insightBills = Number(revenue?.bills || 0);
      const busiestHour = extreme(hours, true, true);
      const idlestHour = extreme(hours, false, true);
      const busiestDay = extreme(weekdays, true, false);
      const idlestDay = extreme(weekdays, false, false);

      return {
        stats,
        summary,
        financialSummary: {
          startDate: range.startDate,
          endDate: range.endDate,
          grossCollected: gross,
          refunded,
          netCollected: gross - refunded,
          billCount,
          refundCount: Number(collections?.refund_count || 0),
          averageOrderValue: billCount ? (gross - refunded) / billCount : 0,
          unpaidCount: Number(unpaidOrders?.unpaid_count || 0),
          unpaidTotal: Number(unpaidOrders?.unpaid_total || 0),
          paymentMethods: summarizeMethods(mergedMethods),
          refunds,
        },
        topProducts: topProdRows.results || [],
        recentOrders: recentOrderRows.results || [],
        insights: {
          windowDays: days,
          aov: insightBills ? Number(revenue?.net || 0) / insightBills : 0,
          avgPrepTimeMinutes: prep?.count && prep.avg_minutes != null ? Math.round(prep.avg_minutes) : null,
          topStaff: staffRows.results || [],
          topCategories: categoryRows.results || [],
          busiestHour: busiestHour && { hour: busiestHour.index, orderCount: busiestHour.count },
          idlestHour: idlestHour && { hour: idlestHour.index, orderCount: idlestHour.count },
          busiestDayOfWeek: busiestDay && { dayIndex: busiestDay.index, orderCount: busiestDay.count },
          idlestDayOfWeek: idlestDay && { dayIndex: idlestDay.index, orderCount: idlestDay.count },
        },
      };
    });
  }

  if (path === '/reports/daily-stats' || path === '/reports/summary') {
    const [sales, activity, tables, turns, methods] = await Promise.all([
      env.DB.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed', 'refunded')`)
        .bind(orgId, ...scope.values, range.start, range.end).first<{ total: number }>(),
      env.DB.prepare(`SELECT SUM(CASE WHEN status IN ('pending','preparing','active') THEN 1 ELSE 0 END) AS running, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, COUNT(*) AS total FROM synced_orders WHERE ${orderFilter} AND status IN ('pending','preparing','active')`)
        .bind(...orderParams).first<{ running: number; pending: number; total: number }>(),
      env.DB.prepare(`SELECT COUNT(*) AS count FROM dining_tables WHERE organization_id = ? AND ${scope.sql} AND status = 'occupied' AND is_active = 1`)
        .bind(orgId, ...scope.values).first<{ count: number }>(),
      env.DB.prepare(`SELECT AVG((julianday(completed_at) - julianday(ordered_at)) * 1440) AS avg_minutes, COUNT(*) AS count FROM synced_orders WHERE ${orderFilter} AND order_type = 'dine_in' AND status = 'completed' AND completed_at IS NOT NULL AND completed_at >= ordered_at`)
        .bind(...orderParams).first<{ avg_minutes: number | null; count: number }>(),
      env.DB.prepare(`SELECT payment_method AS method, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed','refunded') AND amount > 0 GROUP BY payment_method ORDER BY total DESC`)
        .bind(orgId, ...scope.values, range.start, range.end).all<{ method: string; count: number; total: number }>(),
    ]);
    const paymentMethods = summarizeMethods(methods.results || []);
    if (path.endsWith('/daily-stats')) {
      return Response.json({
        sales: Number(sales?.total || 0),
        runningOrders: Number(activity?.running || 0),
        pendingOrders: Number(activity?.pending || 0),
        tablesOccupied: Number(tables?.count || 0),
        avgTableTurnMinutes: turns?.count && turns.avg_minutes != null ? Math.round(turns.avg_minutes) : null,
        paymentMethods,
      });
    }
    const branchFilter = branchClause(branches, 'o');
    const [orders, bills, newCustomers] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(grand_total), 0) AS total FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND ordered_at < ?`)
        .bind(orgId, ...scope.values, range.start, range.end).first<{ count: number; total: number }>(),
      env.DB.prepare(`SELECT COUNT(DISTINCT order_id) AS count, COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS total, COALESCE(SUM(amount), 0) AS collected FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed','refunded')`)
        .bind(orgId, ...scope.values, range.start, range.end).first<{ count: number; total: number; collected: number }>(),
      env.DB.prepare(`
        SELECT COUNT(DISTINCT c.id) AS count FROM customers c
        WHERE c.organization_id = ? AND c.created_at >= ? AND c.created_at < ?
          AND EXISTS (
            SELECT 1 FROM synced_orders o
            WHERE o.organization_id = c.organization_id AND o.customer_phone = c.phone AND ${branchFilter.sql}
          )
      `).bind(orgId, range.start, range.end, ...branchFilter.values).first<{ count: number }>(),
    ]);
    return Response.json({ summary: { date: range.startDate, orders: { count: Number(orders?.count || 0), total: Number(orders?.total || 0) }, bills: { count: Number(bills?.count || 0), total: Number(bills?.total || 0), collected: Number(bills?.collected || 0) }, customers: { new: Number(newCustomers?.count || 0) }, paymentMethods } });
  }

  if (path === '/reports/financial-summary') {
    const refundScope = branchClause(branches, 'p');
    const [collections, methodRows, refundRows, paidOrdersWithoutLedger, paidOrderMethods, unpaidOrders] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(DISTINCT CASE WHEN amount > 0 AND parent_payment_id IS NULL THEN order_id END) AS bill_count, COUNT(CASE WHEN amount < 0 AND parent_payment_id IS NOT NULL THEN 1 END) AS refund_count, COALESCE(SUM(CASE WHEN amount > 0 AND parent_payment_id IS NULL THEN amount ELSE 0 END), 0) AS gross_collected, COALESCE(SUM(CASE WHEN amount < 0 AND parent_payment_id IS NOT NULL THEN -amount ELSE 0 END), 0) AS refunded FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND status IN ('completed','refunded')`)
        .bind(orgId, ...scope.values, range.start, range.end).first<{ bill_count: number; refund_count: number; gross_collected: number; refunded: number }>(),
      env.DB.prepare(`SELECT payment_method AS method, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND created_at < ? AND amount > 0 AND parent_payment_id IS NULL AND status IN ('completed','refunded') GROUP BY payment_method ORDER BY total DESC`)
        .bind(orgId, ...scope.values, range.start, range.end).all<{ method: string; count: number; total: number }>(),
      env.DB.prepare(`SELECT p.id, p.amount, p.payment_method AS method, p.refund_reason AS reason, p.created_at, p.parent_payment_id, p.order_id, p.cashier_name, o.order_number, original.created_at AS paid_at FROM customer_payments p JOIN synced_orders o ON o.id = p.order_id LEFT JOIN customer_payments original ON original.id = p.parent_payment_id WHERE p.organization_id = ? AND ${refundScope.sql} AND p.created_at >= ? AND p.created_at < ? AND p.amount < 0 AND p.parent_payment_id IS NOT NULL ORDER BY p.created_at DESC LIMIT 50`)
        .bind(orgId, ...refundScope.values, range.start, range.end).all<any>(),
      env.DB.prepare(`SELECT COUNT(*) AS bill_count, COALESCE(SUM(grand_total), 0) AS gross_collected FROM synced_orders WHERE ${orderFilter} AND payment_status = 'paid' AND NOT EXISTS (SELECT 1 FROM customer_payments cp WHERE cp.order_id = synced_orders.id AND cp.status IN ('completed','refunded'))`)
        .bind(...orderParams).first<{ bill_count: number; gross_collected: number }>(),
      env.DB.prepare(`SELECT COALESCE(NULLIF(payment_method, ''), 'upi') AS method, COUNT(*) AS count, COALESCE(SUM(grand_total), 0) AS total FROM synced_orders WHERE ${orderFilter} AND payment_status = 'paid' AND NOT EXISTS (SELECT 1 FROM customer_payments cp WHERE cp.order_id = synced_orders.id AND cp.status IN ('completed','refunded')) GROUP BY method`)
        .bind(...orderParams).all<{ method: string; count: number; total: number }>(),
      env.DB.prepare(`SELECT COUNT(*) AS unpaid_count, COALESCE(SUM(grand_total), 0) AS unpaid_total FROM synced_orders WHERE ${orderFilter} AND payment_status IN ('unpaid', 'partial')`)
        .bind(...orderParams).first<{ unpaid_count: number; unpaid_total: number }>(),
    ]);
    const gross = Number(collections?.gross_collected || 0) + Number(paidOrdersWithoutLedger?.gross_collected || 0);
    const refunded = Number(collections?.refunded || 0);
    const billCount = Number(collections?.bill_count || 0) + Number(paidOrdersWithoutLedger?.bill_count || 0);
    const mergedMethodMap = new Map<string, { method: string; count: number; total: number }>();
    for (const row of [...(methodRows.results || []), ...(paidOrderMethods.results || [])]) {
      const key = (row.method || 'unknown').toLowerCase();
      const existing = mergedMethodMap.get(key) || { method: key, count: 0, total: 0 };
      existing.count += Number(row.count || 0);
      existing.total += Number(row.total || 0);
      mergedMethodMap.set(key, existing);
    }
    const mergedMethods = Array.from(mergedMethodMap.values()).sort((a, b) => b.total - a.total);
    const refunds = (refundRows.results || []).map((row) => ({ id: row.id, amount: Math.abs(Number(row.amount)), method: row.method, reason: row.reason, created_at: row.created_at, bill_number: `PAY-${row.parent_payment_id || row.id}`, paid_at: row.paid_at || '', order_number: row.order_number, approved_by_name: row.cashier_name || 'Unknown' }));
    return Response.json({
      financialSummary: {
        startDate: range.startDate,
        endDate: range.endDate,
        grossCollected: gross,
        refunded,
        netCollected: gross - refunded,
        billCount,
        refundCount: Number(collections?.refund_count || 0),
        averageOrderValue: billCount ? (gross - refunded) / billCount : 0,
        unpaidCount: Number(unpaidOrders?.unpaid_count || 0),
        unpaidTotal: Number(unpaidOrders?.unpaid_total || 0),
        paymentMethods: summarizeMethods(mergedMethods),
        refunds,
      },
    });
  }

  if (path === '/reports/topProducts') {
    const limit = boundedLimit(url.searchParams.get('limit'), 20);
    return cachedReport(`${range.startDate}:${range.endDate}:${limit}`, async () => {
      const rows = await env.DB.prepare(`SELECT MAX(i.product_id) AS product_id, i.product_name, SUM(i.quantity) AS total_quantity, SUM(i.subtotal) AS total_revenue, COUNT(DISTINCT i.order_id) AS order_count FROM synced_order_items i JOIN synced_orders o ON o.id = i.order_id WHERE o.organization_id = ? AND o.${scope.sql} AND o.ordered_at >= ? AND o.ordered_at < ? AND o.status != 'cancelled' GROUP BY i.product_name ORDER BY total_quantity DESC, total_revenue DESC LIMIT ?`)
        .bind(orgId, ...scope.values, range.start, range.end, limit).all();
      return { topProducts: rows.results || [] };
    });
  }

  if (path === '/reports/recentOrders') {
    const limit = boundedLimit(url.searchParams.get('limit'), 20);
    const rows = await env.DB.prepare(`SELECT id, order_number, status, grand_total AS total, customer_name, table_number AS table_name, ordered_at AS created_at FROM synced_orders WHERE ${orderFilter} ORDER BY ordered_at DESC LIMIT ?`)
      .bind(...orderParams, limit).all();
    return Response.json({ recentOrders: rows.results || [] });
  }

  if (path === '/reports/insights') {
    const requestedDays = Number(url.searchParams.get('days'));
    const days = Number.isInteger(requestedDays) ? Math.min(Math.max(requestedDays, 1), 365) : 30;
    const insightsStart = localMidnightUtc(shiftDate(range.endDate, -days), zone);
    const [staffRows, categoryRows, prep, timeRows, revenue] = await Promise.all([
      env.DB.prepare(`SELECT created_by_user_id AS user_id, COALESCE(created_by_name, 'Staff') AS name, 'staff' AS role, SUM(grand_total) AS revenue, COUNT(*) AS orderCount FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND status != 'cancelled' AND created_by_user_id IS NOT NULL GROUP BY created_by_user_id, created_by_name ORDER BY revenue DESC LIMIT 5`)
        .bind(orgId, ...scope.values, insightsStart).all(),
      env.DB.prepare(`SELECT c.id AS category_id, COALESCE(c.name, 'Uncategorized') AS name, SUM(i.quantity) AS quantity, SUM(i.subtotal) AS revenue FROM synced_order_items i JOIN synced_orders o ON o.id = i.order_id LEFT JOIN master_products p ON p.id = i.product_id LEFT JOIN master_categories c ON c.id = p.category_id WHERE o.organization_id = ? AND o.${scope.sql} AND o.ordered_at >= ? AND o.status != 'cancelled' GROUP BY c.id, c.name ORDER BY revenue DESC LIMIT 5`)
        .bind(orgId, ...scope.values, insightsStart).all(),
      env.DB.prepare(`SELECT AVG((julianday(ready_at) - julianday(started_at)) * 1440) AS avg_minutes, COUNT(*) AS count FROM kitchen_tickets WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND started_at IS NOT NULL AND ready_at IS NOT NULL AND status != 'cancelled'`)
        .bind(orgId, ...scope.values, insightsStart).first<{ avg_minutes: number | null; count: number }>(),
      env.DB.prepare(`SELECT ordered_at FROM synced_orders WHERE organization_id = ? AND ${scope.sql} AND ordered_at >= ? AND status != 'cancelled' ORDER BY ordered_at DESC LIMIT 5000`)
        .bind(orgId, ...scope.values, insightsStart).all<{ ordered_at: string }>(),
      env.DB.prepare(`SELECT COUNT(DISTINCT CASE WHEN amount > 0 AND parent_payment_id IS NULL THEN order_id END) AS bills, COALESCE(SUM(amount), 0) AS net FROM customer_payments WHERE organization_id = ? AND ${scope.sql} AND created_at >= ? AND status IN ('completed','refunded')`)
        .bind(orgId, ...scope.values, insightsStart).first<{ bills: number; net: number }>(),
    ]);
    const hours = Array.from({ length: 24 }, () => 0);
    const weekdays = Array.from({ length: 7 }, () => 0);
    const dtf = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
    for (const row of timeRows.results || []) {
      const instant = new Date(row.ordered_at);
      const parts = dtf.formatToParts(instant);
      const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
      const weekdayIndex = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(values.weekday);
      const hour = Number(values.hour);
      if (weekdayIndex >= 0) weekdays[weekdayIndex] += 1;
      if (Number.isInteger(hour) && hour >= 0 && hour < 24) hours[hour] += 1;
    }
    const extreme = (values: number[], max: boolean, nonZeroOnly: boolean) => {
      let index = -1;
      values.forEach((count, current) => { if ((!nonZeroOnly || count > 0) && (index < 0 || (max ? count > values[index] : count < values[index]))) index = current; });
      return index < 0 ? null : { index, count: values[index] };
    };
    const bills = Number(revenue?.bills || 0);
    return Response.json({ windowDays: days, aov: bills ? Number(revenue?.net || 0) / bills : 0, avgPrepTimeMinutes: prep?.count && prep.avg_minutes != null ? Math.round(prep.avg_minutes) : null, topStaff: staffRows.results || [], topCategories: categoryRows.results || [], busiestHour: extreme(hours, true, true) && { hour: extreme(hours, true, true)!.index, orderCount: extreme(hours, true, true)!.count }, idlestHour: extreme(hours, false, true) && { hour: extreme(hours, false, true)!.index, orderCount: extreme(hours, false, true)!.count }, busiestDayOfWeek: extreme(weekdays, true, false) && { dayIndex: extreme(weekdays, true, false)!.index, orderCount: extreme(weekdays, true, false)!.count }, idlestDayOfWeek: extreme(weekdays, false, false) && { dayIndex: extreme(weekdays, false, false)!.index, orderCount: extreme(weekdays, false, false)!.count } });
  }

  return Response.json({ error: 'Report not found' }, { status: 404 });
}
