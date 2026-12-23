/**
 * System Diagnostics & Health API
 *
 * Provides real-time operational diagnostics for offline-first restaurant deployments:
 * SQLite WAL checkpoint status, database integrity, file sizes, outbox queue lag,
 * and memory metrics.
 */

import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { getDatabase, getCurrentSchemaVersion, getDbPath, now } from '../db';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS } from '../../shared/role-permissions';
import { asyncHandler } from '../middleware/async-handler';
import { DEFAULT_CLOUD_SERVER_URL } from '../services/cloud-sync';
import fs from 'fs';
import path from 'path';

const router = Router();

export interface SystemHealthReport {
  status: 'ok' | 'degraded' | 'error';
  timestamp: string;
  uptime_seconds: number;
  database: {
    ok: boolean;
    schema_version: number;
    path: string;
    size_bytes: number;
    wal_size_bytes: number;
    integrity: string;
    wal_checkpoint: {
      busy: number;
      log: number;
      checkpointed: number;
    };
  };
  queues: {
    aggregator_outbox_pending: number;
    cloud_sync_outbox_pending: number;
    support_tickets_pending: number;
    diagnostics_pending: number;
  };
  memory: {
    rss_bytes: number;
    heap_used_bytes: number;
    heap_total_bytes: number;
  };
}

export function generateSystemHealthReport(): SystemHealthReport {
  const db = getDatabase();
  const dbPath = getDbPath();
  const walPath = `${dbPath}-wal`;

  let sizeBytes = 0;
  let walSizeBytes = 0;
  try {
    if (fs.existsSync(dbPath)) sizeBytes = fs.statSync(dbPath).size;
    if (fs.existsSync(walPath)) walSizeBytes = fs.statSync(walPath).size;
  } catch {
    // Non-fatal if stat fails
  }

  // Database integrity check
  let integrity = 'unknown';
  try {
    const row = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
    integrity = row?.integrity_check || 'unknown';
  } catch (err: any) {
    integrity = `error: ${err.message}`;
  }

  // Passive WAL checkpoint status query
  let walCheckpoint = { busy: 0, log: 0, checkpointed: 0 };
  try {
    const cpRow = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get() as any;
    if (cpRow) {
      walCheckpoint = {
        busy: Number(cpRow.busy || 0),
        log: Number(cpRow.log || 0),
        checkpointed: Number(cpRow.checkpointed || 0),
      };
    }
  } catch {
    // Non-fatal
  }

  // Queue lags
  let aggregatorPending = 0;
  try {
    const row = db.prepare("SELECT COUNT(*) as c FROM aggregator_outbox WHERE status = 'pending'").get() as any;
    aggregatorPending = row?.c || 0;
  } catch {
    aggregatorPending = 0;
  }

  let cloudPending = 0;
  try {
    const row = db.prepare('SELECT COUNT(*) as c FROM cloud_sync_outbox').get() as any;
    cloudPending = row?.c || 0;
  } catch {
    cloudPending = 0;
  }

  let supportPending = 0;
  try {
    const row = db.prepare('SELECT COUNT(*) as c FROM support_ticket_outbox').get() as any;
    supportPending = row?.c || 0;
  } catch {
    supportPending = 0;
  }

  let diagPending = 0;
  try {
    const row = db.prepare('SELECT COUNT(*) as c FROM store_diagnostics_outbox').get() as any;
    diagPending = row?.c || 0;
  } catch {
    diagPending = 0;
  }

  const mem = process.memoryUsage();
  const isHealthy = integrity === 'ok';

  return {
    status: isHealthy ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime_seconds: Math.floor(process.uptime()),
    database: {
      ok: isHealthy,
      schema_version: getCurrentSchemaVersion(),
      path: dbPath,
      size_bytes: sizeBytes,
      wal_size_bytes: walSizeBytes,
      integrity,
      wal_checkpoint: walCheckpoint,
    },
    queues: {
      aggregator_outbox_pending: aggregatorPending,
      cloud_sync_outbox_pending: cloudPending,
      support_tickets_pending: supportPending,
      diagnostics_pending: diagPending,
    },
    memory: {
      rss_bytes: mem.rss,
      heap_used_bytes: mem.heapUsed,
      heap_total_bytes: mem.heapTotal,
    },
  };
}

// GET /api/system/health - Comprehensive system diagnostics report
router.get('/health', requireRole(...ROLE_ACCESS.ownerManagerCashier), asyncHandler(async (_req: Request, res: Response) => {
  const report = generateSystemHealthReport();
  res.status(report.status === 'ok' ? 200 : 503).json(report);
}));

// POST /api/system/wal-checkpoint - Truncate and flush WAL log to main DB file
router.post('/wal-checkpoint', requireRole(...ROLE_ACCESS.ownerManager), asyncHandler(async (_req: Request, res: Response) => {
  const db = getDatabase();
  try {
    const result = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as any;
    res.json({
      ok: true,
      checkpoint: {
        busy: Number(result?.busy || 0),
        log: Number(result?.log || 0),
        checkpointed: Number(result?.checkpointed || 0),
      },
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message || 'WAL checkpoint failed' });
  }
}));

// GET /api/system/sync-outbox — inspect failed/pending cloud sync outbox events
router.get('/sync-outbox', requireRole(...ROLE_ACCESS.ownerManager), asyncHandler(async (_req: Request, res: Response) => {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT id, event_type, entity_type, entity_id, status, attempt_count AS attempts, last_error, next_attempt_at AS next_retry_at, created_at, updated_at
    FROM cloud_sync_outbox
    WHERE status != 'delivered'
    ORDER BY created_at DESC LIMIT 200
  `).all();
  res.json({ ok: true, events: rows });
}));

// POST /api/system/sync-outbox/:id/retry — reset failed event to pending for immediate retry
router.post('/sync-outbox/:id/retry', requireRole(...ROLE_ACCESS.ownerManager), asyncHandler(async (req: Request, res: Response) => {
  const db = getDatabase();
  const r = db.prepare("UPDATE cloud_sync_outbox SET status = 'pending', next_attempt_at = NULL, last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(req.params.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Outbox event not found' });
  res.json({ ok: true });
}));

// DELETE /api/system/sync-outbox/:id — discard permanently stuck event
router.delete('/sync-outbox/:id', requireRole(...ROLE_ACCESS.ownerManager), asyncHandler(async (req: Request, res: Response) => {
  const db = getDatabase();
  const r = db.prepare('DELETE FROM cloud_sync_outbox WHERE id = ?').run(req.params.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Outbox event not found' });
  res.json({ ok: true });
}));

// POST /api/system/offline-outbox — persist offline mutations in SQLite across app restarts
router.post('/offline-outbox', asyncHandler(async (req: Request, res: Response) => {
  const method = String(req.body?.method || 'POST').toUpperCase();
  const targetPath = String(req.body?.path || '').trim();
  if (!targetPath) {
    return res.status(400).json({ ok: false, error: 'path is required' });
  }
  const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
    ? req.body.idempotencyKey.trim()
    : `off-${crypto.randomUUID()}`;
  const rawPayload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
  const payload = JSON.stringify({ ...rawPayload, idempotency_key: rawPayload.idempotency_key || idempotencyKey });
  const id = `off-${crypto.randomUUID()}`;
  const ts = now();
  const db = getDatabase();
  db.prepare(`
    INSERT INTO cloud_sync_outbox (id, event_type, entity_type, entity_id, payload, status, attempt_count, created_at, updated_at)
    VALUES (?, 'offline.http', ?, ?, ?, 'pending', 0, ?, ?)
  `).run(id, method, targetPath, payload, ts, ts);
  res.status(201).json({ ok: true, id, idempotencyKey });
}));

// GET /api/system/sync-status — pending outbox count, failed count, & last synced timestamp
router.get('/sync-status', asyncHandler(async (_req: Request, res: Response) => {
  const db = getDatabase();
  const pendingRow = db.prepare(`
    SELECT COUNT(*) AS count FROM cloud_sync_outbox WHERE status != 'delivered'
  `).get() as { count: number } | undefined;
  const failedRow = db.prepare(`
    SELECT COUNT(*) AS count, MAX(last_error) AS last_error
    FROM cloud_sync_outbox
    WHERE status != 'delivered' AND attempt_count > 0 AND last_error IS NOT NULL
  `).get() as { count: number; last_error: string | null } | undefined;
  const lastRow = db.prepare(`
    SELECT MAX(delivered_at) AS last_sync_at FROM cloud_sync_outbox WHERE status = 'delivered'
  `).get() as { last_sync_at: string | null } | undefined;
  res.json({
    ok: true,
    pendingCount: Number(pendingRow?.count || 0),
    failedCount: Number(failedRow?.count || 0),
    lastError: failedRow?.last_error || null,
    lastSyncAt: lastRow?.last_sync_at || null,
    twoHourIntervalMs: 2 * 60 * 60 * 1000,
  });
}));

// POST /api/system/sync-now — flush queued offline.http mutations to Cloud API
router.post('/sync-now', asyncHandler(async (req: Request, res: Response) => {
  const db = getDatabase();
  const authHeader = req.headers.authorization || '';
  const cloudBase = (process.env.OIU_CLOUD_API_URL || DEFAULT_CLOUD_SERVER_URL).replace(/\/+$/, '');
  const pending = db.prepare(`
    SELECT id, entity_type, entity_id, payload, attempt_count
    FROM cloud_sync_outbox
    WHERE event_type = 'offline.http' AND status != 'delivered'
    ORDER BY created_at ASC LIMIT 100
  `).all() as Array<{ id: string; entity_type: string; entity_id: string; payload: string; attempt_count: number }>;

  let synced = 0;
  let failed = 0;
  let lastError: string | null = null;
  const ts = now();

  for (const row of pending) {
    try {
      const apiPath = row.entity_id.startsWith('/api/') ? row.entity_id : `/api${row.entity_id.startsWith('/') ? '' : '/'}${row.entity_id}`;
      let parsedPayload: Record<string, unknown> | null = null;
      try {
        parsedPayload = JSON.parse(row.payload);
      } catch {
        parsedPayload = null;
      }
      const idemKey = typeof parsedPayload?.idempotency_key === 'string' && parsedPayload.idempotency_key.trim()
        ? parsedPayload.idempotency_key.trim()
        : row.id;
      const resp = await fetch(`${cloudBase}${apiPath}`, {
        method: row.entity_type || 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idemKey,
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: row.entity_type === 'GET' ? undefined : row.payload,
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        db.prepare(`
          UPDATE cloud_sync_outbox
          SET status = 'delivered', delivered_at = ?, updated_at = ?, last_error = NULL
          WHERE id = ?
        `).run(ts, ts, row.id);
        synced += 1;
      } else {
        const errText = await resp.text().catch(() => `HTTP ${resp.status}`);
        lastError = errText.slice(0, 300);
        db.prepare(`
          UPDATE cloud_sync_outbox
          SET status = 'failed', attempt_count = attempt_count + 1, last_error = ?, updated_at = ?
          WHERE id = ?
        `).run(lastError, ts, row.id);
        failed += 1;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error';
      lastError = msg.slice(0, 300);
      db.prepare(`
        UPDATE cloud_sync_outbox
        SET attempt_count = attempt_count + 1, last_error = ?, updated_at = ?
        WHERE id = ?
      `).run(lastError, ts, row.id);
      failed += 1;
    }
  }

  // Prune only old acknowledged outbox entries (>7 days); retain all business records locally.
  db.prepare(`
    DELETE FROM cloud_sync_outbox
    WHERE status = 'synced' AND delivered_at IS NOT NULL AND delivered_at < datetime('now', '-7 days')
  `).run();

  const remainingRow = db.prepare(`
    SELECT COUNT(*) AS count FROM cloud_sync_outbox WHERE status != 'synced'
  `).get() as { count: number } | undefined;
  const failedRow = db.prepare(`
    SELECT COUNT(*) AS count, MAX(last_error) AS last_error
    FROM cloud_sync_outbox
    WHERE status != 'synced' AND attempt_count > 0 AND last_error IS NOT NULL
  `).get() as { count: number; last_error: string | null } | undefined;
  const lastRow = db.prepare(`
    SELECT MAX(delivered_at) AS last_sync_at FROM cloud_sync_outbox WHERE status = 'synced'
  `).get() as { last_sync_at: string | null } | undefined;

  res.json({
    ok: true,
    synced,
    failed,
    failedCount: Number(failedRow?.count || 0),
    lastError: lastError || failedRow?.last_error || null,
    pendingCount: Number(remainingRow?.count || 0),
    lastSyncAt: lastRow?.last_sync_at || (synced > 0 ? ts : null),
  });
}));

export const systemRoutes = router;
