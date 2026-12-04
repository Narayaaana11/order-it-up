import { BranchPerformanceSummary, BranchSalesMetric, TopSellingItemMetric } from '../../../../shared/cloud-types';
import { Env } from './pairing';

export async function handleAnalyticsOverview(request: Request, env: Env, orgId: string): Promise<Response> {
  const url = new URL(request.url);
  const dateFrom = url.searchParams.get('from') || new Date(Date.now() - 30 * 86400000).toISOString();
  const dateTo = url.searchParams.get('to') || new Date().toISOString();

  // 1. Fetch all branches of this organization
  const branches = await env.DB.prepare(`
    SELECT id, code, name, is_main_branch FROM branches WHERE organization_id = ?
  `).bind(orgId).all<{ id: string; code: string; name: string; is_main_branch: number }>();

  const startDay = dateFrom.slice(0, 10);
  const endDay = dateTo.slice(0, 10);

  // Check if pre-aggregated daily summaries exist for this org in the requested range
  const summaryMeta = await env.DB.prepare(`
    SELECT COUNT(*) AS cnt, MAX(business_date) AS max_date
    FROM daily_branch_sales
    WHERE organization_id = ? AND business_date >= ? AND business_date <= ?
  `).bind(orgId, startDay, endDay).first<{ cnt: number; max_date: string | null }>();

  const useDailySummaries = Number(summaryMeta?.cnt || 0) > 0;
  const maxSummaryDate = summaryMeta?.max_date || '';
  const needsLiveTail = useDailySummaries && maxSummaryDate < endDay;
  const tailStartIso = maxSummaryDate ? `${maxSummaryDate}T23:59:59.999Z` : dateFrom;

  // 2. Aggregate sales per branch (using daily_branch_sales + any unrolled live tail)
  const branchSalesRows = useDailySummaries
    ? needsLiveTail
      ? await env.DB.prepare(`
          SELECT
            branch_id,
            SUM(order_count) AS order_count,
            COALESCE(SUM(total_sales), 0) AS total_sales,
            COALESCE(SUM(cash_sales), 0) AS cash_sales,
            COALESCE(SUM(digital_sales), 0) AS digital_sales
          FROM (
            SELECT
              branch_id,
              order_count,
              total_sales,
              cash_sales,
              (card_sales + upi_sales + other_sales) AS digital_sales
            FROM daily_branch_sales
            WHERE organization_id = ? AND business_date >= ? AND business_date <= ?
            UNION ALL
            SELECT
              branch_id,
              COUNT(id) AS order_count,
              COALESCE(SUM(grand_total), 0) AS total_sales,
              COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN grand_total ELSE 0 END), 0) AS cash_sales,
              COALESCE(SUM(CASE WHEN payment_method != 'cash' THEN grand_total ELSE 0 END), 0) AS digital_sales
            FROM synced_orders
            WHERE organization_id = ?
              AND ordered_at > ?
              AND ordered_at <= ?
              AND status != 'cancelled'
            GROUP BY branch_id
          )
          GROUP BY branch_id
        `).bind(orgId, startDay, endDay, orgId, tailStartIso, dateTo).all<{
          branch_id: string;
          order_count: number;
          total_sales: number;
          cash_sales: number;
          digital_sales: number;
        }>()
      : await env.DB.prepare(`
          SELECT
            branch_id,
            SUM(order_count) AS order_count,
            COALESCE(SUM(total_sales), 0) AS total_sales,
            COALESCE(SUM(cash_sales), 0) AS cash_sales,
            COALESCE(SUM(card_sales + upi_sales + other_sales), 0) AS digital_sales
          FROM daily_branch_sales
          WHERE organization_id = ? AND business_date >= ? AND business_date <= ?
          GROUP BY branch_id
        `).bind(orgId, startDay, endDay).all<{
          branch_id: string;
          order_count: number;
          total_sales: number;
          cash_sales: number;
          digital_sales: number;
        }>()
    : await env.DB.prepare(`
        SELECT
          branch_id,
          COUNT(id) as order_count,
          COALESCE(SUM(grand_total), 0) as total_sales,
          COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN grand_total ELSE 0 END), 0) as cash_sales,
          COALESCE(SUM(CASE WHEN payment_method != 'cash' THEN grand_total ELSE 0 END), 0) as digital_sales
        FROM synced_orders
        WHERE organization_id = ?
          AND ordered_at >= ? AND ordered_at <= ?
          AND status != 'cancelled'
        GROUP BY branch_id
      `).bind(orgId, dateFrom, dateTo).all<{
        branch_id: string;
        order_count: number;
        total_sales: number;
        cash_sales: number;
        digital_sales: number;
      }>();

  const salesMap = new Map(branchSalesRows.results.map(r => [r.branch_id, r]));

  let totalOrgRevenue = 0;
  let totalOrgOrders = 0;

  const branchMetrics: BranchSalesMetric[] = branches.results.map(b => {
    const sale = salesMap.get(b.id);
    const total_sales = sale?.total_sales || 0;
    const order_count = sale?.order_count || 0;
    totalOrgRevenue += total_sales;
    totalOrgOrders += order_count;

    return {
      branch_id: b.id,
      branch_code: b.code,
      branch_name: b.name,
      is_main_branch: Boolean(b.is_main_branch),
      total_sales,
      order_count,
      average_ticket: order_count > 0 ? Math.round((total_sales / order_count) * 100) / 100 : 0,
      cash_sales: sale?.cash_sales || 0,
      digital_sales: sale?.digital_sales || 0,
    };
  });

  // Sort branches by total sales descending (Top selling branch first)
  branchMetrics.sort((a, b) => b.total_sales - a.total_sales);

  // 3. Overall Top 10 Selling Items across all branches
  const topItemsRows = useDailySummaries
    ? needsLiveTail
      ? await env.DB.prepare(`
          SELECT
            product_name,
            SUM(quantity_sold) AS quantity_sold,
            SUM(total_revenue) AS total_revenue
          FROM (
            SELECT product_name, quantity_sold, total_revenue
            FROM daily_item_sales
            WHERE organization_id = ? AND business_date >= ? AND business_date <= ?
            UNION ALL
            SELECT i.product_name, SUM(i.quantity) AS quantity_sold, SUM(i.subtotal) AS total_revenue
            FROM synced_order_items i
            JOIN synced_orders o ON i.order_id = o.id
            WHERE o.organization_id = ?
              AND o.ordered_at > ?
              AND o.ordered_at <= ?
              AND o.status != 'cancelled'
            GROUP BY i.product_name
          )
          GROUP BY product_name
          ORDER BY quantity_sold DESC
          LIMIT 10
        `).bind(orgId, startDay, endDay, orgId, tailStartIso, dateTo).all<{
          product_name: string;
          quantity_sold: number;
          total_revenue: number;
        }>()
      : await env.DB.prepare(`
          SELECT
            product_name,
            SUM(quantity_sold) AS quantity_sold,
            SUM(total_revenue) AS total_revenue
          FROM daily_item_sales
          WHERE organization_id = ? AND business_date >= ? AND business_date <= ?
          GROUP BY product_name
          ORDER BY quantity_sold DESC
          LIMIT 10
        `).bind(orgId, startDay, endDay).all<{
          product_name: string;
          quantity_sold: number;
          total_revenue: number;
        }>()
    : await env.DB.prepare(`
        SELECT
          i.product_name,
          SUM(i.quantity) as quantity_sold,
          SUM(i.subtotal) as total_revenue
        FROM synced_order_items i
        JOIN synced_orders o ON i.order_id = o.id
        WHERE o.organization_id = ?
          AND o.ordered_at >= ? AND o.ordered_at <= ?
          AND o.status != 'cancelled'
        GROUP BY i.product_name
        ORDER BY quantity_sold DESC
        LIMIT 10
      `).bind(orgId, dateFrom, dateTo).all<{
        product_name: string;
        quantity_sold: number;
        total_revenue: number;
      }>();

  const topItems: TopSellingItemMetric[] = topItemsRows.results.map(r => ({
    product_name: r.product_name,
    quantity_sold: r.quantity_sold,
    total_revenue: r.total_revenue
  }));

  // 4. Top Selling Items per Branch
  const velocityByBranchRows = useDailySummaries
    ? needsLiveTail
      ? await env.DB.prepare(`
          SELECT
            d.branch_id,
            b.name AS branch_name,
            d.product_name,
            SUM(d.quantity_sold) AS quantity_sold,
            SUM(d.total_revenue) AS total_revenue
          FROM (
            SELECT branch_id, product_name, quantity_sold, total_revenue
            FROM daily_item_sales
            WHERE organization_id = ? AND business_date >= ? AND business_date <= ?
            UNION ALL
            SELECT i.branch_id, i.product_name, SUM(i.quantity) AS quantity_sold, SUM(i.subtotal) AS total_revenue
            FROM synced_order_items i
            JOIN synced_orders o ON i.order_id = o.id
            WHERE o.organization_id = ?
              AND o.ordered_at > ?
              AND o.ordered_at <= ?
              AND o.status != 'cancelled'
            GROUP BY i.branch_id, i.product_name
          ) d
          JOIN branches b ON d.branch_id = b.id
          GROUP BY d.branch_id, d.product_name
          ORDER BY quantity_sold DESC
        `).bind(orgId, startDay, endDay, orgId, tailStartIso, dateTo).all<{
          branch_id: string;
          branch_name: string;
          product_name: string;
          quantity_sold: number;
          total_revenue: number;
        }>()
      : await env.DB.prepare(`
          SELECT
            d.branch_id,
            b.name AS branch_name,
            d.product_name,
            SUM(d.quantity_sold) AS quantity_sold,
            SUM(d.total_revenue) AS total_revenue
          FROM daily_item_sales d
          JOIN branches b ON d.branch_id = b.id
          WHERE d.organization_id = ? AND d.business_date >= ? AND d.business_date <= ?
          GROUP BY d.branch_id, d.product_name
          ORDER BY quantity_sold DESC
        `).bind(orgId, startDay, endDay).all<{
          branch_id: string;
          branch_name: string;
          product_name: string;
          quantity_sold: number;
          total_revenue: number;
        }>()
    : await env.DB.prepare(`
        SELECT
          i.branch_id,
          b.name as branch_name,
          i.product_name,
          SUM(i.quantity) as quantity_sold,
          SUM(i.subtotal) as total_revenue
        FROM synced_order_items i
        JOIN branches b ON i.branch_id = b.id
        JOIN synced_orders o ON i.order_id = o.id
        WHERE o.organization_id = ?
          AND o.ordered_at >= ? AND o.ordered_at <= ?
          AND o.status != 'cancelled'
        GROUP BY i.branch_id, i.product_name
        ORDER BY quantity_sold DESC
      `).bind(orgId, dateFrom, dateTo).all<{
        branch_id: string;
        branch_name: string;
        product_name: string;
        quantity_sold: number;
        total_revenue: number;
      }>();

  const itemVelocityByBranch: Record<string, TopSellingItemMetric[]> = {};
  for (const b of branches.results) {
    itemVelocityByBranch[b.id] = [];
  }

  for (const row of velocityByBranchRows.results) {
    if (!itemVelocityByBranch[row.branch_id]) {
      itemVelocityByBranch[row.branch_id] = [];
    }
    if (itemVelocityByBranch[row.branch_id].length < 5) {
      itemVelocityByBranch[row.branch_id].push({
        product_name: row.product_name,
        branch_id: row.branch_id,
        branch_name: row.branch_name,
        quantity_sold: row.quantity_sold,
        total_revenue: row.total_revenue
      });
    }
  }

  const summary: BranchPerformanceSummary = {
    organization_id: orgId,
    date_from: dateFrom,
    date_to: dateTo,
    total_revenue: totalOrgRevenue,
    total_orders: totalOrgOrders,
    branches: branchMetrics,
    top_items: topItems,
    item_velocity_by_branch: itemVelocityByBranch,
  };

  return Response.json(summary);
}

export async function handleInventoryValuation(request: Request, env: Env, orgId: string): Promise<Response> {
  const url = new URL(request.url);
  const branchId = url.searchParams.get('branch_id');
  const branchFilter = branchId && branchId !== 'all' ? ' AND branch_id = ?' : '';
  const params: unknown[] = branchId && branchId !== 'all' ? [orgId, branchId] : [orgId];

  const ingRows = await env.DB.prepare(`
    SELECT id, branch_id, name, unit, current_stock, minimum_stock, cost_per_unit
    FROM ingredients
    WHERE organization_id = ? AND is_active = 1${branchFilter}
    ORDER BY name ASC
  `).bind(...params).all<{
    id: string; branch_id: string; name: string; unit: string;
    current_stock: number; minimum_stock: number; cost_per_unit: number;
  }>();

  const items = (ingRows.results || []).map((row) => {
    const stock = Number(row.current_stock || 0);
    const cost = Number(row.cost_per_unit || 0);
    const minStock = Number(row.minimum_stock || 0);
    return {
      id: row.id,
      branch_id: row.branch_id,
      name: row.name,
      unit: row.unit,
      current_stock: stock,
      minimum_stock: minStock,
      cost_per_unit: cost,
      total_value: Math.round(stock * cost * 100) / 100,
      is_low_stock: stock <= minStock,
    };
  });

  const totalValue = items.reduce((sum, item) => sum + item.total_value, 0);
  const lowStockCount = items.filter((item) => item.is_low_stock).length;

  const scRows = await env.DB.prepare(`
    SELECT sc.id, sc.branch_id, sc.status, sc.notes, sc.created_at
    FROM stock_counts sc
    WHERE sc.organization_id = ?${branchId && branchId !== 'all' ? ' AND sc.branch_id = ?' : ''}
    ORDER BY sc.created_at DESC
    LIMIT 20
  `).bind(...params).all<{ id: string; branch_id: string; status: string; notes: string | null; created_at: string }>();

  return Response.json({
    ok: true,
    valuation: {
      total_value: Math.round(totalValue * 100) / 100,
      total_items: items.length,
      low_stock_count: lowStockCount,
      wastage_value: 0,
    },
    items,
    stock_counts: scRows.results || [],
  });
}

export async function handleMenuEngineering(request: Request, env: Env, orgId: string): Promise<Response> {
  const url = new URL(request.url);
  const branchId = url.searchParams.get('branch_id');
  const hasBranch = Boolean(branchId && branchId !== 'all');
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();

  const itemSummaryMeta = await env.DB.prepare(`
    SELECT COUNT(*) AS cnt FROM daily_item_sales WHERE organization_id = ?
  `).bind(orgId).first<{ cnt: number }>();
  const hasDailyItemSummaries = Number(itemSummaryMeta?.cnt || 0) > 0;

  const itemRows = hasDailyItemSummaries
    ? await env.DB.prepare(`
        SELECT
          p.id,
          p.name,
          COALESCE(c.name, 'Uncategorized') AS category,
          p.base_price,
          COALESCE(SUM(d.quantity_sold), 0) AS quantity_sold,
          COALESCE(SUM(d.total_revenue), 0) AS revenue
        FROM master_products p
        LEFT JOIN master_categories c ON c.id = p.category_id AND c.organization_id = p.organization_id
        LEFT JOIN daily_item_sales d ON d.product_id = p.id AND d.organization_id = p.organization_id${hasBranch ? ' AND d.branch_id = ?' : ''}
        WHERE p.organization_id = ? AND p.is_active = 1
        GROUP BY p.id, p.name, c.name, p.base_price
        ORDER BY revenue DESC, p.name ASC
      `).bind(...(hasBranch ? [branchId, orgId] : [orgId])).all<{
        id: string; name: string; category: string; base_price: number; quantity_sold: number; revenue: number;
      }>()
    : await env.DB.prepare(`
        SELECT
          p.id,
          p.name,
          COALESCE(c.name, 'Uncategorized') AS category,
          p.base_price,
          COALESCE(SUM(oi.quantity), 0) AS quantity_sold,
          COALESCE(SUM(oi.subtotal), 0) AS revenue
        FROM master_products p
        LEFT JOIN master_categories c ON c.id = p.category_id AND c.organization_id = p.organization_id
        LEFT JOIN synced_order_items oi ON oi.product_id = p.id AND oi.ordered_at >= ?
        LEFT JOIN synced_orders o ON o.id = oi.order_id AND o.organization_id = p.organization_id AND o.status != 'cancelled'${hasBranch ? ' AND o.branch_id = ?' : ''}
        WHERE p.organization_id = ? AND p.is_active = 1
        GROUP BY p.id, p.name, c.name, p.base_price
        ORDER BY revenue DESC, p.name ASC
      `).bind(...(hasBranch ? [thirtyDaysAgo, branchId, orgId] : [thirtyDaysAgo, orgId])).all<{
        id: string; name: string; category: string; base_price: number; quantity_sold: number; revenue: number;
      }>();

  const items = (itemRows.results || []).map((row) => {
    const qty = Number(row.quantity_sold || 0);
    const rev = Number(row.revenue || 0);
    const price = Number(row.base_price || 0);
    const classification = qty >= 10 ? 'star' : qty > 0 ? 'plowhorse' : 'puzzle';
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      price,
      quantity_sold: qty,
      revenue: Math.round(rev * 100) / 100,
      classification,
    };
  });

  const totalRevenue = items.reduce((sum, item) => sum + item.revenue, 0);
  const starsCount = items.filter((item) => item.classification === 'star').length;

  const hourRows = await env.DB.prepare(`
    SELECT CAST(strftime('%H', o.ordered_at) AS INTEGER) AS hour, COUNT(*) AS orders
    FROM synced_orders o
    WHERE o.organization_id = ? AND o.ordered_at >= ? AND o.status != 'cancelled'${hasBranch ? ' AND o.branch_id = ?' : ''}
    GROUP BY hour
    ORDER BY hour ASC
  `).bind(...(hasBranch ? [orgId, thirtyDaysAgo, branchId] : [orgId, thirtyDaysAgo])).all<{ hour: number; orders: number }>();

  const hourMap = new Map<number, number>((hourRows.results || []).map((r) => [Number(r.hour), Number(r.orders)]));
  const peakHours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    orders: hourMap.get(hour) || 0,
  }));

  return Response.json({
    ok: true,
    summary: {
      total_items: items.length,
      total_revenue: Math.round(totalRevenue * 100) / 100,
      stars_count: starsCount,
    },
    items,
    peak_hours: peakHours,
  });
}
