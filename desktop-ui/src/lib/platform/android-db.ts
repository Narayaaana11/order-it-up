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
  {
    version: 2,
    name: 'offline_event_counters_and_indexes',
    statements: [
      `CREATE TABLE IF NOT EXISTS local_counters (
        counter_key TEXT PRIMARY KEY,
        value INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_orders_branch_created ON orders (branch_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id)`,
      `CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments (order_id)`,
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
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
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

export async function listOutboxEvents(limit = 100): Promise<Array<Record<string, unknown>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];

  const { rows } = await native.sqliteQuery<OutboxEventRecord>({
    sql: `SELECT * FROM sync_outbox WHERE status != 'delivered' ORDER BY created_at DESC LIMIT ?`,
    params: [limit],
  });
  return rows.map((r) => ({
    ...r,
    attempts: r.retry_count,
    last_error: r.error_message,
  }));
}

export async function retryOutboxEvent(id: string): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return;

  const nowIso = new Date().toISOString();
  await native.sqliteExec({
    sql: `UPDATE sync_outbox SET status = 'pending', next_retry_at = ?, error_message = NULL WHERE id = ?`,
    params: [nowIso, id],
  });
}

export async function deleteOutboxEvent(id: string): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return;

  await native.sqliteExec({
    sql: `DELETE FROM sync_outbox WHERE id = ?`,
    params: [id],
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

export async function getNextOfflineTokenNumber(branchId: string): Promise<{
  tokenNumber: number;
  tokenLabel: string;
  orderNumber: string;
}> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  if (!ready || !native) {
    const fallback = Math.floor(Date.now() % 1000) + 1;
    return {
      tokenNumber: fallback,
      tokenLabel: `#${String(fallback).padStart(3, '0')}`,
      orderNumber: `OFF-${datePart}-${String(fallback).padStart(3, '0')}`,
    };
  }

  const counterKey = `token:${branchId}:${datePart}`;
  const nowIso = new Date().toISOString();
  await native.sqliteTransaction({
    statements: [
      {
        sql: `INSERT INTO local_counters (counter_key, value, updated_at) VALUES (?, 1, ?)
              ON CONFLICT(counter_key) DO UPDATE SET value = value + 1, updated_at = excluded.updated_at`,
        params: [counterKey, nowIso],
      },
    ],
  });

  const { rows } = await native.sqliteQuery<{ value: number }>({
    sql: `SELECT value FROM local_counters WHERE counter_key = ?`,
    params: [counterKey],
  });
  const tokenNumber = Number(rows[0]?.value || 1);
  return {
    tokenNumber,
    tokenLabel: `#${String(tokenNumber).padStart(3, '0')}`,
    orderNumber: `OFF-${datePart}-${String(tokenNumber).padStart(3, '0')}`,
  };
}

export async function upsertOfflineCategory(
  organizationId: string,
  cat: Record<string, unknown>,
  enqueueSync = false,
  branchId = 'default',
  terminalId = 'android-terminal',
): Promise<Record<string, unknown>> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const nowIso = new Date().toISOString();
  const id = String(cat.id || generateUuid());
  const record: Record<string, unknown> = { ...cat, id, organization_id: organizationId, is_active: cat.is_active ?? 1, updated_at: nowIso };
  const stmt = {
    sql: `INSERT OR REPLACE INTO categories (id, organization_id, name, sort_order, is_active, payload_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    params: [
      id,
      organizationId,
      String(record.name || 'Category'),
      Number(record.sort_order ?? 0),
      record.is_active === false || record.is_active === 0 ? 0 : 1,
      JSON.stringify(record),
      nowIso,
    ],
  };

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'category.upsert',
        entityType: 'category',
        entityId: id,
        method: 'POST',
        path: '/categories',
        payload: record,
      },
      [stmt],
    );
  } else if (native) {
    await native.sqliteExec(stmt);
  }
  return record;
}

export async function upsertOfflineProduct(
  organizationId: string,
  prod: Record<string, unknown>,
  enqueueSync = false,
  branchId = 'default',
  terminalId = 'android-terminal',
): Promise<Record<string, unknown>> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const nowIso = new Date().toISOString();
  const id = String(prod.id || generateUuid());
  const price = Number(prod.price ?? prod.base_price ?? 0);
  const record: Record<string, unknown> = {
    ...prod,
    id,
    organization_id: organizationId,
    price,
    base_price: price,
    is_active: prod.is_active ?? 1,
    updated_at: nowIso,
  };
  const stmt = {
    sql: `INSERT OR REPLACE INTO products (id, organization_id, category_id, name, sku, barcode, base_price, tax_rate, is_active, payload_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      id,
      organizationId,
      record.category_id ? String(record.category_id) : null,
      String(record.name || 'Item'),
      record.sku ? String(record.sku) : null,
      record.barcode ? String(record.barcode) : null,
      price,
      Number(record.tax_rate ?? 0),
      record.is_active === false || record.is_active === 0 ? 0 : 1,
      JSON.stringify(record),
      nowIso,
    ],
  };

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'product.upsert',
        entityType: 'product',
        entityId: id,
        method: 'POST',
        path: '/products',
        payload: record,
      },
      [stmt],
    );
  } else if (native) {
    await native.sqliteExec(stmt);
  }
  return record;
}

export async function createOfflineOrder(
  organizationId: string,
  branchId: string,
  terminalId: string,
  payload: Record<string, any>,
  enqueueSync = false,
): Promise<Record<string, any>> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const nowIso = new Date().toISOString();
  const id = String(payload.id || generateUuid());
  const { tokenNumber, tokenLabel, orderNumber } = await getNextOfflineTokenNumber(branchId);

  const rawItems: any[] = Array.isArray(payload.items) ? payload.items : [];
  let computedSubtotal = 0;
  const normalizedItems = rawItems.map((item, idx) => {
    const qty = Number(item.quantity ?? 1);
    const unitPrice = Number(item.unit_price ?? item.price ?? 0);
    const lineSub = Number(item.subtotal ?? unitPrice * qty);
    computedSubtotal += lineSub;
    return {
      id: String(item.id || `${id}-item-${idx + 1}`),
      order_id: id,
      product_id: item.product_id ? String(item.product_id) : null,
      product_name: String(item.product_name || item.name || 'Item'),
      quantity: qty,
      unit_price: unitPrice,
      subtotal: lineSub,
      notes: item.notes || null,
      addons: Array.isArray(item.addons) ? item.addons : [],
      created_at: nowIso,
    };
  });

  const subtotal = Number(payload.subtotal ?? computedSubtotal);
  const taxTotal = Number(payload.tax_total ?? 0);
  const discountTotal = Number(payload.discount_total ?? 0);
  const grandTotal = Number(payload.grand_total ?? Math.max(0, subtotal + taxTotal - discountTotal));

  const orderRecord: Record<string, any> = {
    ...payload,
    id,
    organization_id: organizationId,
    branch_id: branchId,
    order_number: payload.order_number || orderNumber,
    token_number: tokenNumber,
    token_label: tokenLabel,
    order_type: String(payload.order_type || 'takeaway'),
    status: String(payload.status || 'pending'),
    kitchen_status: String(payload.kitchen_status || 'pending'),
    payment_status: String(payload.payment_status || 'pending'),
    subtotal,
    tax_total: taxTotal,
    discount_total: discountTotal,
    grand_total: grandTotal,
    items: normalizedItems,
    recorded_offline: true,
    sync_state: enqueueSync ? 'pending' : 'local_only',
    created_at: nowIso,
    updated_at: nowIso,
  };

  const statements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `INSERT OR REPLACE INTO orders (
        id, organization_id, branch_id, order_number, table_id, order_type, status,
        kitchen_status, payment_status, subtotal, tax_total, discount_total, grand_total,
        payload_json, sync_state, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        id,
        organizationId,
        branchId,
        orderRecord.order_number,
        orderRecord.table_id ? String(orderRecord.table_id) : null,
        orderRecord.order_type,
        orderRecord.status,
        orderRecord.kitchen_status,
        orderRecord.payment_status,
        subtotal,
        taxTotal,
        discountTotal,
        grandTotal,
        JSON.stringify(orderRecord),
        orderRecord.sync_state,
        nowIso,
        nowIso,
      ],
    },
    ...normalizedItems.map((it) => ({
      sql: `INSERT OR REPLACE INTO order_items (
        id, order_id, product_id, product_name, quantity, unit_price, subtotal, payload_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        it.id,
        id,
        it.product_id,
        it.product_name,
        it.quantity,
        it.unit_price,
        it.subtotal,
        JSON.stringify(it),
        nowIso,
      ],
    })),
  ];

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'order.create',
        entityType: 'order',
        entityId: id,
        method: 'POST',
        path: '/orders',
        payload: { ...payload, id, order_number: orderRecord.order_number, offline_token: tokenNumber },
      },
      statements,
    );
  } else if (native) {
    await native.sqliteTransaction({ statements });
  }

  return orderRecord;
}

export async function listOfflineOrders(
  organizationId: string,
  branchId: string,
  filters: { status?: string; payment_status?: string; limit?: number } = {},
): Promise<Array<Record<string, any>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];

  const clauses = ['organization_id = ?', 'branch_id = ?'];
  const params: unknown[] = [organizationId, branchId];
  if (filters.status) {
    clauses.push('status = ?');
    params.push(filters.status);
  }
  if (filters.payment_status) {
    clauses.push('payment_status = ?');
    params.push(filters.payment_status);
  }
  params.push(Number(filters.limit || 200));

  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: `SELECT payload_json FROM orders WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
    params,
  });
  return rows.map((r) => JSON.parse(r.payload_json));
}

export async function getOfflineOrderById(orderId: string): Promise<Record<string, any> | null> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return null;

  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: `SELECT payload_json FROM orders WHERE id = ?`,
    params: [orderId],
  });
  return rows[0] ? JSON.parse(rows[0].payload_json) : null;
}

export async function recordOfflinePayment(
  organizationId: string,
  branchId: string,
  terminalId: string,
  orderId: string,
  payload: Record<string, any>,
  enqueueSync = false,
): Promise<{ payment: Record<string, any>; order: Record<string, any> | null }> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const nowIso = new Date().toISOString();
  const paymentId = generateUuid();
  const idempotencyKey = String(payload.idempotency_key || generateUuid());
  const method = String(payload.payment_method || 'cash');
  const amount = Number(payload.amount || 0);

  const paymentRecord: Record<string, any> = {
    id: paymentId,
    order_id: orderId,
    amount,
    payment_method: method,
    status: 'completed',
    external_reference_id: payload.external_reference_id || null,
    idempotency_key: idempotencyKey,
    recorded_offline: true,
    metadata: payload.metadata || null,
    created_at: nowIso,
  };

  const existingOrder = await getOfflineOrderById(orderId);
  const updatedOrder = existingOrder
    ? {
        ...existingOrder,
        payment_status: 'paid',
        payment_method: method,
        status: existingOrder.status === 'pending' ? 'completed' : existingOrder.status,
        updated_at: nowIso,
      }
    : null;

  const statements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `INSERT OR IGNORE INTO payments (
        id, order_id, amount, payment_method, status, external_reference_id,
        idempotency_key, recorded_offline, payload_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      params: [
        paymentId,
        orderId,
        amount,
        method,
        'completed',
        paymentRecord.external_reference_id,
        idempotencyKey,
        JSON.stringify(paymentRecord),
        nowIso,
      ],
    },
  ];

  if (updatedOrder) {
    statements.push({
      sql: `UPDATE orders SET payment_status = 'paid', status = ?, payload_json = ?, updated_at = ? WHERE id = ?`,
      params: [updatedOrder.status, JSON.stringify(updatedOrder), nowIso, orderId],
    });
  }

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'payment.record',
        entityType: 'payment',
        entityId: paymentId,
        method: 'POST',
        path: `/orders/${orderId}/payments`,
        payload: { ...payload, idempotency_key: idempotencyKey, recorded_offline: true },
        idempotencyKey,
      },
      statements,
    );
  } else if (native) {
    await native.sqliteTransaction({ statements });
  }

  return { payment: paymentRecord, order: updatedOrder };
}

export async function getOfflineOrderPayments(orderId: string): Promise<Array<Record<string, any>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];

  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: `SELECT payload_json FROM payments WHERE order_id = ? ORDER BY created_at ASC`,
    params: [orderId],
  });
  return rows.map((r) => JSON.parse(r.payload_json));
}

export async function updateOfflineOrderStatus(
  organizationId: string,
  branchId: string,
  terminalId: string,
  orderId: string,
  status: string,
  enqueueSync = false,
): Promise<Record<string, any> | null> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const existing = await getOfflineOrderById(orderId);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const updated = { ...existing, status, updated_at: nowIso };
  const stmt = {
    sql: `UPDATE orders SET status = ?, payload_json = ?, updated_at = ? WHERE id = ?`,
    params: [status, JSON.stringify(updated), nowIso, orderId],
  };

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'order.status',
        entityType: 'order',
        entityId: orderId,
        method: 'PATCH',
        path: `/orders/${orderId}/status`,
        payload: { status },
      },
      [stmt],
    );
  } else if (native) {
    await native.sqliteExec(stmt);
  }
  return updated;
}

export async function getOfflineReportSummary(
  organizationId: string,
  branchId: string,
): Promise<{
  total_orders: number;
  paid_orders: number;
  gross_sales: number;
  tax_total: number;
  payment_breakdown: Record<string, { count: number; amount: number }>;
}> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) {
    return { total_orders: 0, paid_orders: 0, gross_sales: 0, tax_total: 0, payment_breakdown: {} };
  }

  const orderAgg = await native.sqliteQuery<{
    total_orders: number;
    paid_orders: number;
    gross_sales: number;
    tax_total: number;
  }>({
    sql: `SELECT
            COUNT(*) AS total_orders,
            SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_orders,
            COALESCE(SUM(CASE WHEN status != 'cancelled' THEN grand_total ELSE 0 END), 0) AS gross_sales,
            COALESCE(SUM(CASE WHEN status != 'cancelled' THEN tax_total ELSE 0 END), 0) AS tax_total
          FROM orders
          WHERE organization_id = ? AND branch_id = ?`,
    params: [organizationId, branchId],
  });

  const payAgg = await native.sqliteQuery<{ payment_method: string; cnt: number; amt: number }>({
    sql: `SELECT p.payment_method, COUNT(*) AS cnt, COALESCE(SUM(p.amount), 0) AS amt
          FROM payments p
          INNER JOIN orders o ON o.id = p.order_id
          WHERE o.organization_id = ? AND o.branch_id = ? AND p.status = 'completed'
          GROUP BY p.payment_method`,
    params: [organizationId, branchId],
  });

  const breakdown: Record<string, { count: number; amount: number }> = {};
  for (const row of payAgg.rows) {
    breakdown[row.payment_method] = {
      count: Number(row.cnt || 0),
      amount: Number(row.amt || 0),
    };
  }

  const summary = orderAgg.rows[0] || { total_orders: 0, paid_orders: 0, gross_sales: 0, tax_total: 0 };
  return {
    total_orders: Number(summary.total_orders || 0),
    paid_orders: Number(summary.paid_orders || 0),
    gross_sales: Number(summary.gross_sales || 0),
    tax_total: Number(summary.tax_total || 0),
    payment_breakdown: breakdown,
  };
}

export async function exportOfflineOrdersCsv(organizationId: string, branchId: string): Promise<string> {
  const orders = await listOfflineOrders(organizationId, branchId, { limit: 10000 });
  const header = ['OrderNumber', 'Token', 'CreatedAt', 'OrderType', 'Status', 'PaymentStatus', 'PaymentMethod', 'Subtotal', 'Tax', 'Discount', 'GrandTotal'];
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [header.join(',')];
  for (const o of orders) {
    lines.push([
      escape(o.order_number),
      escape(o.token_label || o.token_number || ''),
      escape(o.created_at),
      escape(o.order_type),
      escape(o.status),
      escape(o.payment_status),
      escape(o.payment_method || ''),
      Number(o.subtotal || 0).toFixed(2),
      Number(o.tax_total || 0).toFixed(2),
      Number(o.discount_total || 0).toFixed(2),
      Number(o.grand_total || 0).toFixed(2),
    ].join(','));
  }
  return lines.join('\n');
}

export async function appendOfflineOrderItems(
  organizationId: string,
  branchId: string,
  terminalId: string,
  orderId: string,
  items: Array<Record<string, any>>,
  enqueueSync = false,
): Promise<Record<string, any> | null> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const existing = await getOfflineOrderById(orderId);
  if (!existing) return null;

  const existingItems = Array.isArray(existing.items) ? existing.items : [];
  const appended = items.map((item) => ({
    ...item,
    id: item.id || generateUuid(),
    quantity: Number(item.quantity || 1),
    unit_price: Number(item.unit_price ?? item.price ?? 0),
    total_price: Number(item.total_price ?? Number(item.quantity || 1) * Number(item.unit_price ?? item.price ?? 0)),
  }));
  const mergedItems = [...existingItems, ...appended];
  const addedSubtotal = appended.reduce((sum, item) => sum + Number(item.total_price || 0), 0);
  const subtotal = Number((Number(existing.subtotal || 0) + addedSubtotal).toFixed(2));
  const grandTotal = Number((Number(existing.grand_total || 0) + addedSubtotal).toFixed(2));
  const nowIso = new Date().toISOString();
  const updated = {
    ...existing,
    items: mergedItems,
    subtotal,
    grand_total: grandTotal,
    total: grandTotal,
    updated_at: nowIso,
  };

  const stmt = {
    sql: `UPDATE orders SET subtotal = ?, grand_total = ?, payload_json = ?, updated_at = ? WHERE id = ?`,
    params: [subtotal, grandTotal, JSON.stringify(updated), nowIso, orderId],
  };

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'order.items_append',
        entityType: 'order',
        entityId: orderId,
        method: 'POST',
        path: `/orders/${orderId}/items`,
        payload: { items: appended },
      },
      [stmt],
    );
  } else if (native) {
    await native.sqliteExec(stmt);
  }
  return updated;
}

export async function recordOfflineRefund(
  organizationId: string,
  branchId: string,
  terminalId: string,
  payload: Record<string, any>,
  enqueueSync = false,
): Promise<Record<string, any>> {
  await ensureAndroidDbReady();
  const native = getNativePlugin();
  const refundId = String(payload.id || generateUuid());
  const orderId = String(payload.order_id || '');
  const amount = Number(payload.amount || 0);
  const nowIso = new Date().toISOString();
  const refundRecord = {
    id: refundId,
    order_id: orderId,
    amount,
    reason: payload.reason || 'Customer refund',
    payment_method: payload.payment_method || 'cash',
    status: 'completed',
    recorded_offline: true,
    created_at: nowIso,
  };

  const statements: Array<{ sql: string; params?: unknown[] }> = [];
  if (orderId) {
    const existing = await getOfflineOrderById(orderId);
    if (existing) {
      const updated = { ...existing, payment_status: 'refunded', status: 'refunded', updated_at: nowIso };
      statements.push({
        sql: `UPDATE orders SET payment_status = 'refunded', status = 'refunded', payload_json = ?, updated_at = ? WHERE id = ?`,
        params: [JSON.stringify(updated), nowIso, orderId],
      });
    }
  }

  if (enqueueSync) {
    await enqueueOutboxInTransaction(
      {
        organizationId,
        branchId,
        terminalId,
        eventType: 'refund.create',
        entityType: 'refund',
        entityId: refundId,
        method: 'POST',
        path: '/refunds',
        payload: refundRecord,
      },
      statements,
    );
  } else if (native && statements.length > 0) {
    await native.sqliteTransaction({ statements });
  }
  return refundRecord;
}

export async function recordOfflineCashClosure(
  organizationId: string,
  branchId: string,
  terminalId: string,
  payload: Record<string, any>,
  enqueueSync = false,
): Promise<Record<string, any>> {
  await ensureAndroidDbReady();
  const closureId = String(payload.id || generateUuid());
  const nowIso = new Date().toISOString();
  const closureRecord = {
    ...payload,
    id: closureId,
    organization_id: organizationId,
    branch_id: branchId,
    terminal_id: terminalId,
    closed_at: payload.closed_at || nowIso,
    recorded_offline: true,
    created_at: nowIso,
  };

  if (enqueueSync) {
    await enqueueOutboxInTransaction({
      organizationId,
      branchId,
      terminalId,
      eventType: 'cash_closure.create',
      entityType: 'cash_closure',
      entityId: closureId,
      method: 'POST',
      path: '/cash-closures',
      payload: closureRecord,
    });
  }
  return closureRecord;
}

export async function cacheTablesSnapshot(branchId: string, tables: Array<Record<string, any>>): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native || !Array.isArray(tables) || tables.length === 0) return;
  const nowIso = new Date().toISOString();
  await native.sqliteTransaction({
    statements: tables.map((t) => ({
      sql: `INSERT OR REPLACE INTO tables_cache (id, branch_id, name, status, current_order_id, payload_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        String(t.id),
        String(t.branch_id || branchId),
        String(t.name || t.label || `Table ${t.id}`),
        String(t.status || 'available'),
        t.current_order_id ? String(t.current_order_id) : null,
        JSON.stringify(t),
        nowIso,
      ],
    })),
  });
}

export async function getCachedTables(branchId: string): Promise<Array<Record<string, any>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];
  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: 'SELECT payload_json FROM tables_cache WHERE branch_id = ? ORDER BY name ASC',
    params: [branchId],
  });
  return rows.map((r) => {
    try { return JSON.parse(r.payload_json); } catch { return null; }
  }).filter(Boolean) as Array<Record<string, any>>;
}

export async function cacheCustomersSnapshot(organizationId: string, customers: Array<Record<string, any>>): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native || !Array.isArray(customers) || customers.length === 0) return;
  const nowIso = new Date().toISOString();
  await native.sqliteTransaction({
    statements: customers.map((c) => ({
      sql: `INSERT OR REPLACE INTO customers_cache (id, organization_id, name, phone, email, payload_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        String(c.id),
        organizationId,
        String(c.name || ''),
        c.phone ? String(c.phone) : null,
        c.email ? String(c.email) : null,
        JSON.stringify(c),
        nowIso,
      ],
    })),
  });
}

export async function getCachedCustomers(organizationId: string): Promise<Array<Record<string, any>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];
  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: 'SELECT payload_json FROM customers_cache WHERE organization_id = ? ORDER BY name ASC',
    params: [organizationId],
  });
  return rows.map((r) => {
    try { return JSON.parse(r.payload_json); } catch { return null; }
  }).filter(Boolean) as Array<Record<string, any>>;
}

export async function cacheAddonGroupsSnapshot(organizationId: string, groups: Array<Record<string, any>>): Promise<void> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native || !Array.isArray(groups) || groups.length === 0) return;
  const nowIso = new Date().toISOString();
  await native.sqliteTransaction({
    statements: groups.map((g) => ({
      sql: `INSERT OR REPLACE INTO addon_groups (id, organization_id, name, payload_json, updated_at)
            VALUES (?, ?, ?, ?, ?)`,
      params: [String(g.id), organizationId, String(g.name || ''), JSON.stringify(g), nowIso],
    })),
  });
}

export async function getCachedAddonGroups(organizationId: string): Promise<Array<Record<string, any>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];
  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: 'SELECT payload_json FROM addon_groups WHERE organization_id = ? ORDER BY name ASC',
    params: [organizationId],
  });
  return rows.map((r) => {
    try { return JSON.parse(r.payload_json); } catch { return null; }
  }).filter(Boolean) as Array<Record<string, any>>;
}

export async function listOfflineCashClosures(branchId: string): Promise<Array<Record<string, any>>> {
  const ready = await ensureAndroidDbReady();
  const native = getNativePlugin();
  if (!ready || !native) return [];
  const { rows } = await native.sqliteQuery<{ payload_json: string }>({
    sql: `SELECT payload_json FROM sync_outbox
          WHERE entity_type = 'cash_closure' AND branch_id = ?
          ORDER BY created_at DESC LIMIT 50`,
    params: [branchId],
  });
  return rows.map((r) => {
    try { return JSON.parse(r.payload_json); } catch { return null; }
  }).filter(Boolean) as Array<Record<string, any>>;
}
