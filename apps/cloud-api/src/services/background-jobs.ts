import type { Env } from '../routes/pairing';

export type BackgroundJobType =
  | 'whatsapp.receipt'
  | 'analytics.rollup'
  | 'receipt.render'
  | 'webhook.notify';

export interface BackgroundJobPayload {
  organizationId: string;
  branchId?: string | null;
  jobType: BackgroundJobType;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

/**
 * Enqueues a non-critical background job.
 * Uses Cloudflare Queues when env.BACKGROUND_QUEUE is configured, otherwise
 * records an idempotent D1 outbox row and executes asynchronously via ctx.waitUntil.
 * Never use this for critical order persistence or payment ledger writes.
 */
export async function enqueueBackgroundJob(
  env: Env & { BACKGROUND_QUEUE?: { send: (msg: unknown) => Promise<void> } },
  ctx: ExecutionContext | undefined,
  job: BackgroundJobPayload,
): Promise<{ queued: boolean; mode: 'queue' | 'outbox' }> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  if (env.BACKGROUND_QUEUE) {
    try {
      await env.BACKGROUND_QUEUE.send({
        id,
        ...job,
        createdAt: now,
      });
      return { queued: true, mode: 'queue' };
    } catch {
      // Fall through to D1 outbox on queue send failure
    }
  }

  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO background_jobs (
        id, organization_id, branch_id, job_type, idempotency_key,
        payload_json, status, attempts, max_attempts, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 3, ?, ?)`
    )
      .bind(
        id,
        job.organizationId,
        job.branchId || null,
        job.jobType,
        job.idempotencyKey,
        JSON.stringify(job.payload),
        now,
        now,
      )
      .run();
  } catch {
    // Outbox table may not exist in older local test DBs; never fail the primary request.
    return { queued: false, mode: 'outbox' };
  }

  const runAsync = processSingleJob(env, id, job).catch(() => {});
  if (ctx?.waitUntil) {
    ctx.waitUntil(runAsync);
  }
  return { queued: true, mode: 'outbox' };
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '[::1]' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return false;
  }
  return true;
}

export async function processSingleJob(env: Env, jobId: string, job: BackgroundJobPayload): Promise<boolean> {
  const now = new Date().toISOString();
  const claimResult = await env.DB.prepare(
    `UPDATE background_jobs
     SET status = 'processing', attempts = attempts + 1, updated_at = ?
     WHERE id = ? AND status = 'pending'`
  )
    .bind(now, jobId)
    .run();

  if (Number(claimResult?.meta?.changes || 0) === 0) {
    return false;
  }

  try {
    // Job execution hooks (idempotent by idempotencyKey)
    if (job.jobType === 'analytics.rollup') {
      const targetBranchId = job.branchId || '';
      const targetDate = (job.createdAt || now).slice(0, 10);
      if (targetBranchId) {
        await env.DB.prepare(
          `INSERT INTO daily_branch_sales (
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
             AND branch_id = ?
             AND status != 'cancelled'
             AND substr(ordered_at, 1, 10) = ?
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
             updated_at = excluded.updated_at`
        ).bind(now, job.organizationId, targetBranchId, targetDate).run();
      }
    } else if (job.jobType === 'webhook.notify') {
      const targetUrl = typeof job.payload?.url === 'string' ? job.payload.url.trim() : '';
      if (!isSafeExternalHttpsUrl(targetUrl)) {
        throw new Error('Invalid or unsafe webhook destination URL');
      }
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': job.idempotencyKey },
        body: JSON.stringify(job.payload),
      });
      if (!res.ok) {
        throw new Error(`Webhook delivery failed with HTTP ${res.status}`);
      }
    } else if (job.jobType === 'receipt.render') {
      const orderId = typeof job.payload?.orderId === 'string' ? job.payload.orderId.trim() : '';
      if (!orderId) throw new Error('receipt.render requires payload.orderId');
      const order = await env.DB.prepare(
        `SELECT id, order_number, grand_total FROM synced_orders WHERE id = ? AND organization_id = ?`
      ).bind(orderId, job.organizationId).first<{ id: string; order_number: string; grand_total: number }>();
      if (!order) throw new Error(`Order ${orderId} not found for receipt.render`);
    } else if (job.jobType === 'whatsapp.receipt') {
      const orderId = typeof job.payload?.orderId === 'string' ? job.payload.orderId.trim() : '';
      const phone = typeof job.payload?.phone === 'string' ? job.payload.phone.trim() : '';
      if (!orderId || !phone) throw new Error('whatsapp.receipt requires payload.orderId and payload.phone');
      const gatewayUrl = typeof job.payload?.gatewayUrl === 'string' ? job.payload.gatewayUrl.trim() : '';
      if (gatewayUrl) {
        if (!isSafeExternalHttpsUrl(gatewayUrl)) {
          throw new Error('Invalid or unsafe WhatsApp gateway URL');
        }
        const res = await fetch(gatewayUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': job.idempotencyKey },
          body: JSON.stringify({ orderId, phone, organizationId: job.organizationId }),
        });
        if (!res.ok) {
          throw new Error(`WhatsApp receipt delivery failed with HTTP ${res.status}`);
        }
      }
    } else {
      throw new Error(`Unsupported background job type: ${String(job.jobType)}`);
    }

    await env.DB.prepare(
      `UPDATE background_jobs SET status = 'completed', updated_at = ? WHERE id = ?`
    )
      .bind(new Date().toISOString(), jobId)
      .run();
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown job error';
    const nextRetry = new Date(Date.now() + 60_000).toISOString();
    await env.DB.prepare(
      `UPDATE background_jobs
       SET status = CASE WHEN attempts >= max_attempts THEN 'dead_letter' ELSE 'pending' END,
           last_error = ?,
           next_retry_at = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(message.slice(0, 500), nextRetry, new Date().toISOString(), jobId)
      .run()
      .catch(() => {});
    return false;
  }
}

export async function processDueBackgroundJobs(env: Env, limit = 20): Promise<number> {
  const now = new Date().toISOString();
  try {
    const rows = await env.DB.prepare(
      `SELECT id, organization_id, branch_id, job_type, idempotency_key, payload_json
       FROM background_jobs
       WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?)
       ORDER BY created_at ASC
       LIMIT ?`
    )
      .bind(now, limit)
      .all<{
        id: string;
        organization_id: string;
        branch_id: string | null;
        job_type: BackgroundJobType;
        idempotency_key: string;
        payload_json: string;
      }>();
    let processed = 0;
    for (const row of rows.results || []) {
      await processSingleJob(env, row.id, {
        organizationId: row.organization_id,
        branchId: row.branch_id,
        jobType: row.job_type,
        idempotencyKey: row.idempotency_key,
        payload: JSON.parse(row.payload_json || '{}') as Record<string, unknown>,
      });
      processed += 1;
    }
    return processed;
  } catch {
    return 0;
  }
}
