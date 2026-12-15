import { getNativePlugin } from './android-bridge';
import type { OutboxEventRecord, OutboxStats } from './types';

let initPromise: Promise<boolean> | null = null;

const MIGRATIONS: Array<{ version: number; name: string; statements: string[] }> = [
  {
    version: 1,
    name: 'initial_pos_offline_schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS local_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        sort_order INTEGER DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        category_id TEXT,
        name TEXT NOT NULL,
        sku TEXT,
        barcode TEXT,
        base_price REAL DEFAULT 0,
        tax_rate REAL DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS addon_groups (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS addons (
        id TEXT PRIMARY KEY,
        addon_group_id TEXT NOT NULL,
        name TEXT NOT NULL,
        price REAL DEFAULT 0,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS branch_settings (
        branch_id TEXT PRIMARY KEY,
        settings_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS tables_cache (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        current_order_id TEXT,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS customers_cache (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        phone TEXT,
        email TEXT,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        order_number TEXT,
        table_id TEXT,
        order_type TEXT NOT NULL,
        status TEXT NOT NULL,
        kitchen_status TEXT,
        payment_status TEXT NOT NULL,
        subtotal REAL DEFAULT 0,
        tax_total REAL DEFAULT 0,
        discount_total REAL DEFAULT 0,
        grand_total REAL DEFAULT 0,
        payload_json TEXT NOT NULL,
        sync_state TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        product_id TEXT,
        product_name TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1,
        unit_price REAL NOT NULL DEFAULT 0,
        subtotal REAL NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        amount REAL NOT NULL,
        payment_method TEXT NOT NULL,
        status TEXT NOT NULL,
        external_reference_id TEXT,
        idempotency_key TEXT NOT NULL,
        recorded_offline INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS sync_outbox (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        terminal_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        method TEXT NOT NULL,
        path TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        payload_version INTEGER NOT NULL DEFAULT 1,
        idempotency_key TEXT NOT NULL UNIQUE,
        retry_count INTEGER NOT NULL DEFAULT 0,
        next_retry_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        error_message TEXT,
        created_at TEXT NOT NULL,
        delivered_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_sync_outbox_status_retry ON sync_outbox (status, next_retry_at)`,
      `CREATE TABLE IF NOT EXISTS sync_conflicts (
        id TEXT PRIMARY KEY,
        outbox_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        local_payload_json TEXT NOT NULL,
        server_payload_json TEXT,
        reason TEXT NOT NULL,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS terminal_identity (
        id TEXT PRIMARY KEY,
        organization_id TEXT,
        branch_id TEXT,
        terminal_name TEXT,
        gateway_url TEXT,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
];

export async function ensureAndroidDbReady(): Promise<boolean> {
  const native = getNativePlugin();
  if (!native) return false;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    await native.sqliteExec({
      sql: `CREATE TABLE IF NOT EXISTS local_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )`,
    });

    const { rows } = await native.sqliteQuery<{ version: number }>({
      sql: 'SELECT version FROM local_migrations ORDER BY version ASC',
    });
    const applied = new Set(rows.map((r) => Number(r.version)));

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      const nowIso = new Date().toISOString();
      await native.sqliteTransaction({
        statements: [
          ...migration.statements.map((sql) => ({ sql })),
          {
            sql: 'INSERT INTO local_migrations (version, name, applied_at) VALUES (?, ?, ?)',
            params: [migration.version, migration.name, nowIso],
          },
        ],
      });
    }
    return true;
  })().catch((err) => {
    initPromise = null;
    console.error('[AndroidDB] Failed to initialize SQLite:', err);
    return false;
  });

  return initPromise;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `oiu-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface EnqueueOutboxInput {
  organizationId: string;
  branchId: string;
  terminalId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  method: string;
  path: string;
  payload: unknown;
  idempotencyKey?: string;
}

/**
 * Atomically persists an outbound mutation into sync_outbox.
 * If businessStatements are supplied, they execute in the exact same SQLite transaction.
 */
export async function enqueueOutboxInTransaction(
  input: EnqueueOutboxInput,
  businessStatements: Array<{ sql: string; params?: unknown[] }> = [],
): Promise<OutboxEventRecord | null> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return null;

  const nowIso = new Date().toISOString();
  const id = generateUuid();
  const idempotencyKey = input.idempotencyKey || `${input.entityType}:${input.entityId}:${id}`;
  const payloadJson = JSON.stringify(input.payload ?? {});

  const record: OutboxEventRecord = {
    id,
    organization_id: input.organizationId,
    branch_id: input.branchId,
    terminal_id: input.terminalId,
    event_type: input.eventType,
    entity_type: input.entityType,
    entity_id: input.entityId,
    method: input.method.toUpperCase(),
    path: input.path,
    payload_json: payloadJson,
    payload_version: 1,
    idempotency_key: idempotencyKey,
    retry_count: 0,
    next_retry_at: nowIso,
    status: 'pending',
    error_message: null,
    created_at: nowIso,
    delivered_at: null,
  };

  await native.sqliteTransaction({
    statements: [
      ...businessStatements,
      {
        sql: `INSERT OR IGNORE INTO sync_outbox (
          id, organization_id, branch_id, terminal_id, event_type, entity_type, entity_id,
          method, path, payload_json, payload_version, idempotency_key,
          retry_count, next_retry_at, status, error_message, created_at, delivered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          record.id,
          record.organization_id,
          record.branch_id,
          record.terminal_id,
          record.event_type,
          record.entity_type,
          record.entity_id,
          record.method,
          record.path,
          record.payload_json,
          record.payload_version,
          record.idempotency_key,
          record.retry_count,
          record.next_retry_at,
          record.status,
          record.error_message,
          record.created_at,
          record.delivered_at,
        ],
      },
    ],
  });

  return record;
}

export async function getOutboxStats(): Promise<OutboxStats> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) {
    return { pendingCount: 0, failedCount: 0, conflictCount: 0 };
  }

  const { rows } = await native.sqliteQuery<{ status: string; c: number }>({
    sql: `SELECT status, COUNT(*) as c FROM sync_outbox GROUP BY status`,
  });

  let pendingCount = 0;
  let failedCount = 0;
  let conflictCount = 0;
  for (const row of rows) {
    const count = Number(row.c || 0);
    if (row.status === 'pending') pendingCount += count;
    else if (row.status === 'failed') failedCount += count;
    else if (row.status === 'conflict') conflictCount += count;
  }
  return { pendingCount, failedCount, conflictCount };
}

export async function getDueOutboxEvents(limit = 50): Promise<OutboxEventRecord[]> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];

  const nowIso = new Date().toISOString();
  const { rows } = await native.sqliteQuery<OutboxEventRecord>({
    sql: `SELECT * FROM sync_outbox
          WHERE status IN ('pending', 'failed') AND next_retry_at <= ?
          ORDER BY created_at ASC
          LIMIT ?`,
    params: [nowIso, limit],
  });
  return rows;
}

export async function markOutboxDelivered(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return;

  const nowIso = new Date().toISOString();
  await native.sqliteTransaction({
    statements: ids.map((id) => ({
      sql: `UPDATE sync_outbox SET status = 'delivered', delivered_at = ?, error_message = NULL WHERE id = ?`,
      params: [nowIso, id],
    })),
  });
}

export async function markOutboxFailed(
  id: string,
  retryCount: number,
  errorMessage: string,
  isConflict = false,
): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return;

  const backoffMs = Math.min(300_000, 5_000 * Math.pow(2, Math.min(retryCount, 6)));
  const nextRetry = new Date(Date.now() + backoffMs).toISOString();
  const status = isConflict ? 'conflict' : 'failed';

  await native.sqliteExec({
    sql: `UPDATE sync_outbox
          SET status = ?, retry_count = ?, next_retry_at = ?, error_message = ?
          WHERE id = ?`,
    params: [status, retryCount + 1, nextRetry, errorMessage.slice(0, 500), id],
  });
}

/**
 * Retention rule: ONLY prune acknowledged (delivered) outbox payloads older than retentionDays (7 days).
 * Never delete unacknowledged, failed, or conflict events, and NEVER wipe local business tables.
 */
export async function pruneDeliveredOutbox(retentionDays = 7): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return;

  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  await native.sqliteExec({
    sql: `DELETE FROM sync_outbox WHERE status = 'delivered' AND delivered_at IS NOT NULL AND delivered_at < ?`,
    params: [cutoff],
  });
}

export async function cacheCatalogSnapshot(
  organizationId: string,
  categories: Array<Record<string, unknown>>,
  products: Array<Record<string, unknown>>,
): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return;

  const nowIso = new Date().toISOString();
  const statements: Array<{ sql: string; params?: unknown[] }> = [];

  for (const cat of categories) {
    statements.push({
      sql: `INSERT OR REPLACE INTO categories (id, organization_id, name, sort_order, is_active, payload_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        String(cat.id),
        organizationId,
        String(cat.name || ''),
        Number(cat.sort_order ?? 0),
        cat.is_active === false || cat.is_active === 0 ? 0 : 1,
        JSON.stringify(cat),
        nowIso,
      ],
    });
  }

  for (const prod of products) {
    statements.push({
      sql: `INSERT OR REPLACE INTO products (id, organization_id, category_id, name, sku, barcode, base_price, tax_rate, is_active, payload_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        String(prod.id),
        organizationId,
        prod.category_id ? String(prod.category_id) : null,
        String(prod.name || ''),
        prod.sku ? String(prod.sku) : null,
        prod.barcode ? String(prod.barcode) : null,
        Number(prod.base_price ?? prod.price ?? 0),
        Number(prod.tax_rate ?? 0),
        prod.is_active === false || prod.is_active === 0 ? 0 : 1,
        JSON.stringify(prod),
        nowIso,
      ],
    });
  }

  if (statements.length > 0) {
    await native.sqliteTransaction({ statements });
  }
}

export async function getCachedCatalog(organizationId: string): Promise<{
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
}> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return { categories: [], products: [] };

  const catRes = await native.sqliteQuery<{ payload_json: string }>({
    sql: `SELECT payload_json FROM categories WHERE organization_id = ? AND is_active = 1 ORDER BY sort_order ASC`,
    params: [organizationId],
  });
  const prodRes = await native.sqliteQuery<{ payload_json: string }>({
    sql: `SELECT payload_json FROM products WHERE organization_id = ? AND is_active = 1`,
    params: [organizationId],
  });

  return {
    categories: catRes.rows.map((r) => JSON.parse(r.payload_json)),
    products: prodRes.rows.map((r) => JSON.parse(r.payload_json)),
  };
}
