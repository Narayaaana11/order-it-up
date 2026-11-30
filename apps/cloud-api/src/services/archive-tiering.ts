import type { Env } from '../routes/pairing';
import { createR2ArchiveStore, createS3ArchiveStore, type ArchiveObjectStore } from './s3-archive-client';

export const DEFAULT_HOT_RETENTION_DAYS = 90;
const CPU_SAFE_DELETE_LIMIT = 50;

export function resolveArchiveStore(env: Env, fetchFn?: typeof fetch): ArchiveObjectStore | null {
  if (
    env.ARCHIVE_S3_BUCKET &&
    env.ARCHIVE_S3_REGION &&
    env.ARCHIVE_S3_ACCESS_KEY_ID &&
    env.ARCHIVE_S3_SECRET_ACCESS_KEY
  ) {
    return createS3ArchiveStore(
      {
        bucket: env.ARCHIVE_S3_BUCKET,
        region: env.ARCHIVE_S3_REGION,
        accessKeyId: env.ARCHIVE_S3_ACCESS_KEY_ID,
        secretAccessKey: env.ARCHIVE_S3_SECRET_ACCESS_KEY,
        sessionToken: env.ARCHIVE_S3_SESSION_TOKEN,
        endpoint: env.ARCHIVE_S3_ENDPOINT,
      },
      fetchFn,
    );
  }
  if (env.MEDIA_BUCKET) {
    return createR2ArchiveStore(env.MEDIA_BUCKET);
  }
  return null;
}

export interface ArchivedOrderRecord {
  id: string;
  organization_id: string;
  branch_id: string;
  terminal_id: string | null;
  order_number: string;
  order_type: string;
  status: string;
  subtotal: number;
  tax_total: number;
  discount_total: number;
  grand_total: number;
  payment_method: string;
  ordered_at: string;
  synced_at: string;
  items: Array<{
    id: string;
    product_id: string | null;
    product_name: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
    tax_amount: number;
    discount_amount: number;
  }>;
}

export function archiveR2Key(orgId: string, archiveMonth: string, branchId: string): string {
  return `${orgId}/archive/orders/${archiveMonth}/${branchId}.ndjson.gz`;
}

export function computeHotCutoffIso(hotDays = DEFAULT_HOT_RETENTION_DAYS, nowDate = new Date()): string {
  const cutoff = new Date(nowDate.getTime() - hotDays * 86_400_000);
  return cutoff.toISOString();
}

export async function gzipString(text: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(text);
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  await writer.write(encoded);
  await writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gunzipToString(body: ReadableStream<Uint8Array> | Uint8Array): Promise<string> {
  const sourceStream =
    body instanceof Uint8Array
      ? new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(body);
            controller.close();
          },
        })
      : body;
  const ds = new DecompressionStream('gzip');
  const decompressedStream = sourceStream.pipeThrough(ds as unknown as TransformStream<Uint8Array, Uint8Array>);
  return new Response(decompressedStream).text();
}

/**
 * Rolls up synced_orders and synced_order_items into permanent D1 daily summary tables.
 * Idempotent via ON CONFLICT DO UPDATE so re-running for a date range is always safe.
 */
export async function rollupDailySummariesForOrg(
  db: D1Database,
  orgId: string,
  sinceIso = '2020-01-01T00:00:00.000Z',
): Promise<{ branchDays: number; itemDays: number }> {
  const nowIso = new Date().toISOString();

  const branchRes = await db
    .prepare(`
      INSERT INTO daily_branch_sales (
        organization_id, branch_id, business_date,
        order_count, total_sales, subtotal_total, tax_total, discount_total,
        cash_sales, card_sales, upi_sales, other_sales, updated_at
      )
      SELECT
        organization_id,
        branch_id,
        substr(ordered_at, 1, 10) AS business_date,
        COUNT(id) AS order_count,
        COALESCE(SUM(grand_total), 0) AS total_sales,
        COALESCE(SUM(subtotal), 0) AS subtotal_total,
        COALESCE(SUM(tax_total), 0) AS tax_total,
        COALESCE(SUM(discount_total), 0) AS discount_total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN grand_total ELSE 0 END), 0) AS cash_sales,
        COALESCE(SUM(CASE WHEN payment_method = 'card' THEN grand_total ELSE 0 END), 0) AS card_sales,
        COALESCE(SUM(CASE WHEN payment_method = 'upi' THEN grand_total ELSE 0 END), 0) AS upi_sales,
        COALESCE(SUM(CASE WHEN payment_method NOT IN ('cash', 'card', 'upi') THEN grand_total ELSE 0 END), 0) AS other_sales,
        ? AS updated_at
      FROM synced_orders
      WHERE organization_id = ?
        AND ordered_at >= ?
        AND status != 'cancelled'
      GROUP BY organization_id, branch_id, substr(ordered_at, 1, 10)
      ON CONFLICT(organization_id, branch_id, business_date) DO UPDATE SET
        order_count = excluded.order_count,
        total_sales = excluded.total_sales,
        subtotal_total = excluded.subtotal_total,
        tax_total = excluded.tax_total,
        discount_total = excluded.discount_total,
        cash_sales = excluded.cash_sales,
        card_sales = excluded.card_sales,
        upi_sales = excluded.upi_sales,
        other_sales = excluded.other_sales,
        updated_at = excluded.updated_at
    `)
    .bind(nowIso, orgId, sinceIso)
    .run();

  const itemRes = await db
    .prepare(`
      INSERT INTO daily_item_sales (
        organization_id, branch_id, business_date,
        product_id, product_name, quantity_sold, total_revenue, order_count, updated_at
      )
      SELECT
        o.organization_id,
        i.branch_id,
        substr(o.ordered_at, 1, 10) AS business_date,
        MAX(i.product_id) AS product_id,
        i.product_name,
        COALESCE(SUM(i.quantity), 0) AS quantity_sold,
        COALESCE(SUM(i.subtotal), 0) AS total_revenue,
        COUNT(DISTINCT i.order_id) AS order_count,
        ? AS updated_at
      FROM synced_order_items i
      JOIN synced_orders o ON o.id = i.order_id
      WHERE o.organization_id = ?
        AND o.ordered_at >= ?
        AND o.status != 'cancelled'
      GROUP BY o.organization_id, i.branch_id, substr(o.ordered_at, 1, 10), i.product_name
      ON CONFLICT(organization_id, branch_id, business_date, product_name) DO UPDATE SET
        product_id = COALESCE(excluded.product_id, daily_item_sales.product_id),
        quantity_sold = excluded.quantity_sold,
        total_revenue = excluded.total_revenue,
        order_count = excluded.order_count,
        updated_at = excluded.updated_at
    `)
    .bind(nowIso, orgId, sinceIso)
    .run();

  return {
    branchDays: branchRes.meta?.changes ?? 0,
    itemDays: itemRes.meta?.changes ?? 0,
  };
}

/**
 * Archives raw orders older than hotDays to R2 (.ndjson.gz) and trims D1 in CPU-safe batches.
 * Never deletes orders unless R2 upload succeeds.
 */
export async function archiveColdOrdersForOrg(
  env: Env,
  orgId: string,
  hotDays = DEFAULT_HOT_RETENTION_DAYS,
  maxMonthsPerRun = 2,
): Promise<{ archivedMonths: number; ordersArchived: number; deletedOrders: number; skippedReason?: string }> {
  // Always keep recent daily summaries fresh (last 7 days)
  const recentWindow = computeHotCutoffIso(7);
  await rollupDailySummariesForOrg(env.DB, orgId, recentWindow);

  const store = resolveArchiveStore(env);
  if (!store) {
    return { archivedMonths: 0, ordersArchived: 0, deletedOrders: 0, skippedReason: 'No archive object store configured (S3 or R2)' };
  }

  const cutoffIso = computeHotCutoffIso(hotDays);
  const cutoffMonth = cutoffIso.slice(0, 7);

  // Find distinct (branch_id, YYYY-MM) buckets strictly older than cutoffMonth
  const buckets = await env.DB
    .prepare(`
      SELECT DISTINCT branch_id, substr(ordered_at, 1, 7) AS archive_month
      FROM synced_orders
      WHERE organization_id = ? AND substr(ordered_at, 1, 7) < ?
      ORDER BY archive_month ASC
      LIMIT ?
    `)
    .bind(orgId, cutoffMonth, maxMonthsPerRun)
    .all<{ branch_id: string; archive_month: string }>();

  let archivedMonths = 0;
  let ordersArchived = 0;
  let deletedOrders = 0;

  for (const bucket of buckets.results || []) {
    const monthStart = `${bucket.archive_month}-01T00:00:00.000Z`;
    const [yr, mo] = bucket.archive_month.split('-').map(Number);
    const nextMonth = mo === 12 ? `${yr + 1}-01` : `${yr}-${String(mo + 1).padStart(2, '0')}`;
    const monthEnd = `${nextMonth}-01T00:00:00.000Z`;

    // Ensure summaries exist for this cold month before any deletion
    await rollupDailySummariesForOrg(env.DB, orgId, monthStart);

    const ordersRes = await env.DB
      .prepare(`
        SELECT id, organization_id, branch_id, terminal_id, order_number, order_type, status,
               subtotal, tax_total, discount_total, grand_total, payment_method, ordered_at, synced_at
        FROM synced_orders
        WHERE organization_id = ? AND branch_id = ? AND ordered_at >= ? AND ordered_at < ?
        ORDER BY ordered_at ASC
      `)
      .bind(orgId, bucket.branch_id, monthStart, monthEnd)
      .all<Omit<ArchivedOrderRecord, 'items'>>();

    const orders = ordersRes.results || [];
    if (orders.length === 0) continue;

    const itemsRes = await env.DB
      .prepare(`
        SELECT i.id, i.order_id, i.product_id, i.product_name, i.quantity, i.unit_price, i.subtotal, i.tax_amount, i.discount_amount
        FROM synced_order_items i
        JOIN synced_orders o ON o.id = i.order_id
        WHERE o.organization_id = ? AND o.branch_id = ? AND o.ordered_at >= ? AND o.ordered_at < ?
      `)
      .bind(orgId, bucket.branch_id, monthStart, monthEnd)
      .all<ArchivedOrderRecord['items'][number] & { order_id: string }>();

    const itemsByOrder = new Map<string, ArchivedOrderRecord['items']>();
    for (const row of itemsRes.results || []) {
      const list = itemsByOrder.get(row.order_id) || [];
      list.push({
        id: row.id,
        product_id: row.product_id,
        product_name: row.product_name,
        quantity: row.quantity,
        unit_price: row.unit_price,
        subtotal: row.subtotal,
        tax_amount: row.tax_amount,
        discount_amount: row.discount_amount,
      });
      itemsByOrder.set(row.order_id, list);
    }

    const r2Key = archiveR2Key(orgId, bucket.archive_month, bucket.branch_id);

    // Merge with any existing archive object so re-runs are idempotent
    const mergedById = new Map<string, ArchivedOrderRecord>();
    const existingBytes = await store.getBytes(r2Key);
    if (existingBytes) {
      const existingText = await gunzipToString(existingBytes);
      for (const line of existingText.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as ArchivedOrderRecord;
          if (parsed?.id) mergedById.set(parsed.id, parsed);
        } catch {
          // ignore malformed line
        }
      }
    }

    let totalItems = 0;
    for (const order of orders) {
      mergedById.set(order.id, {
        ...order,
        items: itemsByOrder.get(order.id) || [],
      });
    }
    const mergedRecords = Array.from(mergedById.values()).sort((a, b) => a.ordered_at.localeCompare(b.ordered_at));
    for (const rec of mergedRecords) {
      totalItems += rec.items.length;
    }

    const ndjson = mergedRecords.map((r) => JSON.stringify(r)).join('\n') + '\n';
    const compressed = await gzipString(ndjson);

    await store.putBytes(r2Key, compressed, {
      contentType: 'application/x-ndjson',
      contentEncoding: 'gzip',
      customMetadata: {
        organizationId: orgId,
        branchId: bucket.branch_id,
        archiveMonth: bucket.archive_month,
        orderCount: String(mergedRecords.length),
      },
    });

    await env.DB
      .prepare(`
        INSERT INTO archive_manifests (organization_id, branch_id, archive_month, r2_key, order_count, item_count, byte_size, archived_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(organization_id, branch_id, archive_month) DO UPDATE SET
          r2_key = excluded.r2_key,
          order_count = excluded.order_count,
          item_count = excluded.item_count,
          byte_size = excluded.byte_size,
          archived_at = excluded.archived_at
      `)
      .bind(orgId, bucket.branch_id, bucket.archive_month, r2Key, mergedRecords.length, totalItems, compressed.byteLength, new Date().toISOString())
      .run();

    // CPU-safe chunked delete of archived orders from D1
    let removed = 0;
    while (removed < orders.length) {
      const delItems = await env.DB
        .prepare(`
          DELETE FROM synced_order_items
          WHERE id IN (
            SELECT i.id FROM synced_order_items i
            JOIN synced_orders o ON o.id = i.order_id
            WHERE o.organization_id = ? AND o.branch_id = ? AND o.ordered_at >= ? AND o.ordered_at < ?
            LIMIT ?
          )
        `)
        .bind(orgId, bucket.branch_id, monthStart, monthEnd, CPU_SAFE_DELETE_LIMIT * 3)
        .run();

      const delOrders = await env.DB
        .prepare(`
          DELETE FROM synced_orders
          WHERE id IN (
            SELECT id FROM synced_orders
            WHERE organization_id = ? AND branch_id = ? AND ordered_at >= ? AND ordered_at < ?
            LIMIT ?
          )
        `)
        .bind(orgId, bucket.branch_id, monthStart, monthEnd, CPU_SAFE_DELETE_LIMIT)
        .run();

      const batchDeleted = delOrders.meta?.changes ?? 0;
      deletedOrders += batchDeleted;
      removed += batchDeleted;
      if (batchDeleted === 0 && (delItems.meta?.changes ?? 0) === 0) break;
    }

    archivedMonths += 1;
    ordersArchived += orders.length;
  }

  return { archivedMonths, ordersArchived, deletedOrders };
}

export async function runScheduledTiering(env: Env): Promise<void> {
  const orgs = await env.DB.prepare('SELECT id FROM organizations').all<{ id: string }>();
  for (const org of orgs.results || []) {
    try {
      await archiveColdOrdersForOrg(env, org.id);
    } catch (error) {
      console.error(`[Tiering] Failed for org ${org.id}:`, error);
    }
  }
}
