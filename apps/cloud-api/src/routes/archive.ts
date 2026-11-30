import type { Env } from './pairing';
import { isAuthorizedForBranch, isOrgAccountant, isOrgOwnerOrAdmin, type UserMembership } from '../rbac';
import { archiveR2Key, gunzipToString, resolveArchiveStore, type ArchivedOrderRecord } from '../services/archive-tiering';

function csvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatOrdersAsCsv(orders: ArchivedOrderRecord[]): string {
  const header = [
    'order_id',
    'branch_id',
    'order_number',
    'order_type',
    'status',
    'payment_method',
    'subtotal',
    'tax_total',
    'discount_total',
    'grand_total',
    'ordered_at',
    'items',
  ].join(',');

  const lines = orders.map((o) => {
    const itemsSummary = (o.items || [])
      .map((item) => `${item.quantity}x ${item.product_name}`)
      .join('; ');
    return [
      csvCell(o.id),
      csvCell(o.branch_id),
      csvCell(o.order_number),
      csvCell(o.order_type),
      csvCell(o.status),
      csvCell(o.payment_method),
      csvCell(o.subtotal),
      csvCell(o.tax_total),
      csvCell(o.discount_total),
      csvCell(o.grand_total),
      csvCell(o.ordered_at),
      csvCell(itemsSummary),
    ].join(',');
  });

  return [header, ...lines].join('\n');
}

async function getAuthorizedBranchIds(
  env: Env,
  orgId: string,
  memberships: UserMembership[],
  requestedBranchId?: string | null,
): Promise<string[] | null> {
  const rows = requestedBranchId
    ? await env.DB
        .prepare('SELECT id FROM branches WHERE id = ? AND organization_id = ?')
        .bind(requestedBranchId, orgId)
        .all<{ id: string }>()
    : await env.DB
        .prepare('SELECT id FROM branches WHERE organization_id = ?')
        .bind(orgId)
        .all<{ id: string }>();

  const orgWide =
    isOrgOwnerOrAdmin(memberships) ||
    isOrgAccountant(memberships) ||
    memberships.some((m) => m.status === 'active' && m.role === 'manager' && m.restaurant_id === null && m.branch_id === null);

  const allowed: string[] = [];
  for (const row of rows.results || []) {
    if (orgWide) {
      allowed.push(row.id);
      continue;
    }
    const access = await isAuthorizedForBranch(env.DB, orgId, memberships, row.id, ['owner', 'manager', 'accountant']);
    if (access.authorized) allowed.push(row.id);
  }

  if (requestedBranchId && allowed.length === 0) return null;
  return allowed;
}

export async function handleArchiveRequest(
  request: Request,
  env: Env,
  path: string,
  method: string,
  orgId: string,
  memberships: UserMembership[],
): Promise<Response | null> {
  if (!path.startsWith('/api/orders/archive')) return null;

  if (method !== 'GET') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const hasRole =
    isOrgOwnerOrAdmin(memberships) ||
    isOrgAccountant(memberships) ||
    memberships.some((m) => m.status === 'active' && (m.role === 'owner' || m.role === 'manager' || m.role === 'accountant'));

  if (!hasRole) {
    return Response.json({ error: 'Forbidden: owner, manager, or accountant role required' }, { status: 403 });
  }

  const url = new URL(request.url);
  const requestedBranchId = url.searchParams.get('branch_id');
  const allowedBranches = await getAuthorizedBranchIds(env, orgId, memberships, requestedBranchId);
  if (allowedBranches === null) {
    return Response.json({ error: 'Forbidden: branch is outside your authorized scope' }, { status: 403 });
  }
  if (allowedBranches.length === 0) {
    return Response.json({ ok: true, months: [], orders: [], total: 0 });
  }

  if (path === '/api/orders/archive/months') {
    const placeholders = allowedBranches.map(() => '?').join(', ');
    const rows = await env.DB
      .prepare(`
        SELECT m.branch_id, b.name AS branch_name, b.code AS branch_code,
               m.archive_month, m.r2_key, m.order_count, m.item_count, m.byte_size, m.archived_at
        FROM archive_manifests m
        JOIN branches b ON b.id = m.branch_id
        WHERE m.organization_id = ? AND m.branch_id IN (${placeholders})
        ORDER BY m.archive_month DESC, b.code ASC
      `)
      .bind(orgId, ...allowedBranches)
      .all();

    return Response.json({ ok: true, months: rows.results || [] });
  }

  if (path === '/api/orders/archive') {
    const store = resolveArchiveStore(env);
    if (!store) {
      return Response.json(
        {
          error: 'Cold archive storage is not configured yet.',
          hint: 'Configure ARCHIVE_S3_BUCKET/ARCHIVE_S3_REGION and AWS secrets (ARCHIVE_S3_ACCESS_KEY_ID, ARCHIVE_S3_SECRET_ACCESS_KEY), or bind MEDIA_BUCKET in wrangler.toml.',
        },
        { status: 503 },
      );
    }

    const month = url.searchParams.get('month') || '';
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return Response.json({ error: 'Query parameter month=YYYY-MM is required' }, { status: 400 });
    }

    const branchId = requestedBranchId || allowedBranches[0];
    const r2Key = archiveR2Key(orgId, month, branchId);
    const bodyBytes = await store.getBytes(r2Key);
    if (!bodyBytes) {
      return Response.json({ error: `No archive found for branch ${branchId} in ${month}` }, { status: 404 });
    }

    const text = await gunzipToString(bodyBytes);
    const query = (url.searchParams.get('q') || '').trim().toLowerCase();
    const format = (url.searchParams.get('format') || 'json').toLowerCase();

    const allOrders: ArchivedOrderRecord[] = [];
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const order = JSON.parse(trimmed) as ArchivedOrderRecord;
        if (!query) {
          allOrders.push(order);
          continue;
        }
        const hay = [
          order.order_number,
          order.payment_method,
          order.status,
          order.order_type,
          ...(order.items || []).map((i) => i.product_name),
        ]
          .join(' ')
          .toLowerCase();
        if (hay.includes(query)) {
          allOrders.push(order);
        }
      } catch {
        // skip corrupted line
      }
    }

    if (format === 'csv') {
      const csv = formatOrdersAsCsv(allOrders);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="orders-${branchId}-${month}.csv"`,
        },
      });
    }

    const limitParam = Number(url.searchParams.get('limit'));
    const offsetParam = Number(url.searchParams.get('offset'));
    const limit = Number.isInteger(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 50;
    const offset = Number.isInteger(offsetParam) && offsetParam >= 0 ? offsetParam : 0;

    return Response.json({
      ok: true,
      branch_id: branchId,
      month,
      r2_key: r2Key,
      total: allOrders.length,
      limit,
      offset,
      orders: allOrders.slice(offset, offset + limit),
    });
  }

  return null;
}
