import { createHash } from 'crypto';
import Decimal from 'decimal.js';
import { Router, Request, Response } from 'express';
import { getDatabase, generateOrderNumber, generateBillNumber, now, parseItemJson, parseRowJson, withTxn, verifyPin, getSettingValue, insertOrderItemAddons, attachEffectiveAddons, utcDayBounds, utcTodayDate } from '../db';
import {
  calculateConfiguredChargeTaxes,
  calculateItemTax,
  combineItemAndChargeTaxes,
  getActiveCountryPack,
  getConfiguredChargeTaxCategories,
  normalizeChargeAmount,
} from '../services/tax';
import { applyPayableRounding } from '../services/tax-engine';
import { notifyKdsUpdate, notifyOrderUpdated } from '../services/kds';
import { cloudSync } from '../services/cloud-sync';
import { validateOrderNotes, validateItemNotes, validateProductQuantity } from './orders-validation';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS, hasRole } from '../../shared/role-permissions';
import { getCurrencyFractionDigits, getCurrencyMinorUnitFactor } from '../countries';
import { getTenantCurrency } from './bills';
import { deductIngredientsForOrderItems, restoreIngredientsForOrderItems } from '../services/inventory-engine';
import { recordAudit } from '../services/audit';
import expressRateLimit from 'express-rate-limit';

const router = Router();
const orderReadRateLimit = expressRateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
const orderWriteRateLimit = expressRateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
const MAX_ORDER_IDEMPOTENCY_KEY_LENGTH = 128;
const OWNER_MANAGER_ROLE_PLACEHOLDERS = ROLE_ACCESS.ownerManager.map(() => '?').join(', ');

function orderIdempotencyKey(req: Request): string | null {
  const raw = req.get('Idempotency-Key');
  if (raw === undefined) return null;
  const supplied = raw.trim();
  if (!supplied) return null;
  if (supplied.length > MAX_ORDER_IDEMPOTENCY_KEY_LENGTH || !/^[\x21-\x7e]+$/.test(supplied)) {
    throw Object.assign(new Error('Idempotency-Key is invalid or too long'), { statusCode: 400 });
  }
  return supplied;
}

function getStoredOrderReplay(
  db: ReturnType<typeof getDatabase>,
  userId: string,
  idempotencyKey: string,
  requestHash: string,
): unknown | null {
  const prior = db.prepare(`
    SELECT request_hash, response_json
    FROM order_idempotency
    WHERE (user_id = ? OR user_id = 'legacy') AND idempotency_key = ?
    ORDER BY CASE WHEN user_id = ? THEN 0 ELSE 1 END
    LIMIT 1
  `).get(userId, idempotencyKey, userId) as { request_hash: string; response_json: string } | undefined;
  if (!prior) return null;
  if (prior.request_hash !== requestHash) {
    throw Object.assign(new Error('Idempotency-Key was already used for a different order request'), { statusCode: 409 });
  }
  try {
    return JSON.parse(prior.response_json);
  } catch {
    throw Object.assign(new Error('Stored order response is invalid'), { statusCode: 500 });
  }
}

// Rate limiting for PIN validation (simple in-memory)
const pinAttempts = new Map<string, { count: number; resetAt: number }>();
const PIN_MAX_ATTEMPTS = 5;
const PIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function checkPinRateLimit(key: string): boolean {
  const now = Date.now();
  // Sweep expired rate limit entries when map grows beyond threshold.
  if (pinAttempts.size > 500) {
    for (const [k, v] of pinAttempts.entries()) {
      if (now > v.resetAt) pinAttempts.delete(k);
    }
  }
  const entry = pinAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    pinAttempts.set(key, { count: 1, resetAt: now + PIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= PIN_MAX_ATTEMPTS) return false;
  entry.count++;
  return true;
}

function syncCustomerTagCounts(db: ReturnType<typeof getDatabase>, customerId: string, items: { product_id: string; quantity: number }[]) {
  const row = db.prepare('SELECT tag_counts FROM customers WHERE id = ?').get(customerId) as { tag_counts: string | null } | undefined;
  if (!row || items.length === 0) return;
  let counts: Record<string, number> = {};
  try { counts = row.tag_counts ? JSON.parse(row.tag_counts) : {}; } catch { counts = {}; }

  const uniqueIds = [...new Set(items.map((item) => item.product_id).filter(Boolean))];
  if (uniqueIds.length === 0) return;
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const productRows = db.prepare(`SELECT id, tags FROM products WHERE id IN (${placeholders})`).all(...uniqueIds) as { id: string; tags: string | null }[];
  const tagsByProduct = new Map<string, string[]>();
  for (const product of productRows) {
    if (!product.tags) continue;
    try {
      const parsed = JSON.parse(product.tags);
      if (Array.isArray(parsed)) tagsByProduct.set(product.id, parsed);
    } catch {
      // Ignore malformed product tags JSON
    }
  }

  for (const item of items) {
    const tags = tagsByProduct.get(item.product_id);
    if (!tags) continue;
    for (const tag of tags) {
      if (tag && typeof tag === 'string') counts[tag] = (counts[tag] || 0) + (item.quantity || 1);
    }
  }
  db.prepare('UPDATE customers SET tag_counts = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(counts), now(), customerId);
}

/** Resolves and validates item add-ons against catalog to enforce authoritative pricing. */
export function resolveItemAddons(
  db: ReturnType<typeof getDatabase>,
  productId: string,
  addons: any[] | null | undefined,
): { id: string; name: string; price: number; quantity: number }[] {
  if (addons !== undefined && addons !== null && !Array.isArray(addons)) {
    throw new Error('Add-ons must be supplied as a list of catalog add-on IDs');
  }
  const requestedAddons = Array.isArray(addons) ? addons : [];

  const linkedGroups = db.prepare(`
    SELECT ag.id, ag.name, ag.is_required, ag.min_selection, ag.max_selection, ag.allow_multiple_quantities
    FROM addon_group_product agp
    JOIN addon_groups ag ON ag.id = agp.addon_group_id AND ag.is_active = 1
    WHERE agp.product_id = ?
  `).all(productId) as {
    id: string; name: string; is_required: number; min_selection: number | null;
    max_selection: number | null; allow_multiple_quantities: number;
  }[];
  const linkedGroupIds = new Set(linkedGroups.map((group) => group.id));

  const resolved: { id: string; name: string; price: number; quantity: number }[] = [];
  const groupSelections = new Map<string, { totalQty: number; hasMultiQty: boolean }>();

  for (const addon of requestedAddons) {
    if (!addon || !addon.id || typeof addon.id !== 'string') {
      throw new Error('Each add-on must reference a valid catalog add-on ID');
    }
    const catalog = db.prepare(`
      SELECT a.id, a.addon_group_id, a.name, a.price, a.is_active
      FROM addons a
      JOIN addon_groups ag ON ag.id = a.addon_group_id AND ag.is_active = 1
      WHERE a.id = ?
    `).get(addon.id) as
      | { id: string; addon_group_id: string; name: string; price: number; is_active: number }
      | undefined;
    if (!catalog) {
      throw new Error(`Add-on "${addon.id}" was not found`);
    }
    if (catalog.is_active !== 1) {
      throw new Error(`Add-on "${catalog.name}" is not available`);
    }
    if (!linkedGroupIds.has(catalog.addon_group_id)) {
      throw new Error(`Add-on "${catalog.name}" is not available for this product`);
    }

    const quantity = addon.quantity ?? 1;
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) {
      throw new Error(`Invalid add-on quantity for "${catalog.name}": must be a positive integer`);
    }

    resolved.push({ id: catalog.id, name: catalog.name, price: Number(catalog.price) || 0, quantity });

    const qty = Math.max(1, Math.floor(quantity));
    const current = groupSelections.get(catalog.addon_group_id) || { totalQty: 0, hasMultiQty: false };
    groupSelections.set(catalog.addon_group_id, {
      totalQty: current.totalQty + qty,
      hasMultiQty: current.hasMultiQty || qty > 1,
    });
  }

  for (const [groupId, selection] of groupSelections.entries()) {
    const group = linkedGroups.find((candidate) => candidate.id === groupId);
    if (!group) continue;

    if (!group.allow_multiple_quantities && selection.hasMultiQty) {
      throw new Error(`Add-on group "${group.name}" does not allow multiple quantities`);
    }

    if (group.max_selection !== null && group.max_selection !== undefined && selection.totalQty > group.max_selection) {
      throw new Error(`Total add-on quantity for group "${group.name}" exceeds maximum allowed (${group.max_selection})`);
    }
  }

  for (const group of linkedGroups) {
    const selected = groupSelections.get(group.id)?.totalQty || 0;
    const minimum = Math.max(Number(group.min_selection) || 0, group.is_required ? 1 : 0);
    if (selected < minimum) {
      throw new Error(`Selection for group "${group.name}" requires at least ${minimum} item(s)`);
    }
  }

  return resolved;
}

router.get('/', orderReadRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const db = getDatabase();
    const wheres: string[] = [];
    const params: any[] = [];

    if (req.query.status) {
      const statuses = (req.query.status as string).split(',');
      if (statuses.length === 1) {
        wheres.push('status = ?');
        params.push(statuses[0]);
      } else {
        wheres.push(`status IN (${statuses.map(() => '?').join(',')})`);
        params.push(...statuses);
      }
    }
    if (req.query.type) {
      wheres.push('type = ?');
      params.push(req.query.type);
    }
    // Filter by UTC day or date range across indexed created_at column.
    if (req.query.today && req.query.today !== '0' && req.query.today !== 'false') {
      const [s, e] = utcDayBounds(utcTodayDate());
      wheres.push('created_at >= ? AND created_at < ?');
      params.push(s, e);
    } else {
      const startDate = typeof req.query.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.start_date) ? req.query.start_date : null;
      const endDate = typeof req.query.end_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.end_date) ? req.query.end_date : null;
      if (startDate) {
        wheres.push('created_at >= ?');
        params.push(utcDayBounds(startDate)[0]);
      }
      if (endDate) {
        wheres.push('created_at < ?');
        params.push(utcDayBounds(endDate)[1]);
      }
    }
    if (req.query.table_id) {
      wheres.push('table_id = ?');
      params.push(req.query.table_id);
    }
    if (req.query.open_tabs === '1' || req.query.open_tabs === 'true') {
      wheres.push("tab_name IS NOT NULL AND tab_name != '' AND status NOT IN ('completed', 'cancelled')");
    }
    if (user.role === 'server') {
      wheres.push('user_id = ?');
      params.push(user.userId);
    }
    // Cursor pagination: `before` / `after` are ORDER BY keys (created_at),
    // composed with `id` to break ties when many orders share a second.
    if (typeof req.query.before_id === 'string' && /^\d+$/.test(req.query.before_id)) {
      const oid = parseInt(req.query.before_id, 10);
      const ref = db.prepare('SELECT created_at FROM orders WHERE id = ?').get(oid) as { created_at: string } | undefined;
      if (ref) {
        wheres.push('(created_at, id) < (?, ?)');
        params.push(ref.created_at, oid);
      }
    }

    const whereSql = wheres.length > 0 ? `WHERE ${wheres.join(' AND ')}` : '';
    // Limit per-page items with default 50 and maximum 500.
    const requestedPerPage = req.query.per_page ? parseInt(req.query.per_page as string, 10) : NaN;
    const perPage = Number.isInteger(requestedPerPage) && requestedPerPage > 0
      ? Math.min(requestedPerPage, 500)
      : 50;
    const perPagePlusOne = perPage + 1;

    const orders = db.prepare(`
      SELECT * FROM orders
      ${whereSql}
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(...params, perPagePlusOne) as any[];

    const hasMore = orders.length > perPage;
    const pageOrders = hasMore ? orders.slice(0, perPage) : orders;
    const nextCursor = hasMore ? pageOrders[pageOrders.length - 1].id : null;

    // Batch hydrate relations for page orders.
    const ordersWithRelations = batchHydrateOrders(db, pageOrders);

    res.json({
      orders: ordersWithRelations,
      ...(nextCursor !== null && { nextCursor }),
    });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/** Batches order relations (items, table, customer, bill) into IN queries. */
function batchHydrateOrders(db: ReturnType<typeof getDatabase>, orders: any[]) {
  if (orders.length === 0) return [];
  // Normalize JSON text columns on orders and items.
  const parsedOrders = orders.map(parseRowJson);
  const ids = parsedOrders.map((o) => o.id);
  const tableIds = Array.from(new Set(parsedOrders.map((o: any) => o.table_id).filter(Boolean)));
  const customerIds = Array.from(new Set(parsedOrders.map((o: any) => o.customer_id).filter(Boolean)));

  const orderIdsCsv = `(${ids.map(() => '?').join(',')})`;
  const itemsRows = db.prepare(`SELECT * FROM order_items WHERE order_id IN ${orderIdsCsv} ORDER BY order_id, id`).all(...ids).map(parseItemJson);
  // Attach resolved addons and regroup by order_id.
  const itemsWithAddons = attachEffectiveAddons(db, itemsRows as any[]);
  const itemsByOrder = new Map<number, any[]>();
  for (const it of itemsWithAddons) {
    const list = itemsByOrder.get(it.order_id) || [];
    list.push(it);
    itemsByOrder.set(it.order_id, list);
  }

  const tablesById = new Map<string, any>();
  if (tableIds.length > 0) {
    const ph = tableIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM tables WHERE id IN (${ph})`).all(...tableIds) as any[];
    for (const t of rows) tablesById.set(t.id, t);
  }
  const customersById = new Map<string, any>();
  if (customerIds.length > 0) {
    const ph = customerIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM customers WHERE id IN (${ph})`).all(...customerIds);
    for (const c of rows as any[]) customersById.set(c.id, parseRowJson(c));
  }
  const billsByOrderId = new Map<number, any[]>();
  const billsById = new Map<number, any>();
  const billRows = db.prepare(`SELECT * FROM bills WHERE order_id IN ${orderIdsCsv}`).all(...ids) as any[];
  for (const b of billRows) {
    const parsed = parseRowJson(b);
    const siblings = billsByOrderId.get(parsed.order_id) || [];
    siblings.push(parsed);
    billsByOrderId.set(parsed.order_id, siblings);
    billsById.set(parsed.id, parsed);
  }
  const loyaltyByBillId = new Map<number, { earned: number; redeemed: number }>();
  if (billsById.size > 0) {
    const billIds = Array.from(billsById.keys());
    const ph = billIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT bill_id, type, COALESCE(SUM(amount),0) as total FROM loyalty_ledger WHERE bill_id IN (${ph}) AND type IN ('credit', 'debit') GROUP BY bill_id, type`).all(...billIds) as { bill_id: number; type: 'credit' | 'debit'; total: number }[];
    for (const r of rows) {
      const current = loyaltyByBillId.get(r.bill_id) || { earned: 0, redeemed: 0 };
      if (r.type === 'credit') current.earned = Number(r.total) || 0;
      if (r.type === 'debit') current.redeemed = Number(r.total) || 0;
      loyaltyByBillId.set(r.bill_id, current);
    }
  }
  const loyaltyEnabled = ['true', '1'].includes(getSettingValue('loyalty_enabled') || '');
  const loyaltyByCustomerId = new Map<string, { credits: number; debits: number }>();
  const billCustomerIds = Array.from(new Set(Array.from(billsById.values()).map((bill) => bill.customer_id).filter(Boolean)));
  if (loyaltyEnabled && billCustomerIds.length > 0) {
    const ph = billCustomerIds.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT customer_id, type, COALESCE(SUM(amount), 0) as total
      FROM loyalty_ledger
      WHERE customer_id IN (${ph})
        AND type IN ('credit', 'debit')
      GROUP BY customer_id, type
    `).all(...billCustomerIds) as { customer_id: string | number; type: 'credit' | 'debit'; total: number }[];
    for (const r of rows) {
      const key = String(r.customer_id);
      const current = loyaltyByCustomerId.get(key) || { credits: 0, debits: 0 };
      if (r.type === 'credit') current.credits = Number(r.total) || 0;
      if (r.type === 'debit') current.debits = Number(r.total) || 0;
      loyaltyByCustomerId.set(key, current);
    }
  }

  return parsedOrders.map((order) => {
    const itemList = itemsByOrder.get(order.id) || [];
    const tableRow = order.table_id ? tablesById.get(order.table_id) : null;
    const table = tableRow ? { ...tableRow, name: tableRow.number } : null;
    const customer = order.customer_id ? customersById.get(order.customer_id) : null;
    const bills = billsByOrderId.get(order.id) || [];
    for (const billRow of bills) {
      if (billRow.customer_id) {
        const billLoyalty = loyaltyByBillId.get(billRow.id) || { earned: 0, redeemed: 0 };
        const customerLoyalty = loyaltyByCustomerId.get(String(billRow.customer_id));
        billRow.points_earned = billLoyalty.earned;
        billRow.points_redeemed = billLoyalty.redeemed;
        billRow.points_balance = loyaltyEnabled && customerLoyalty
          ? Math.max(0, customerLoyalty.credits - customerLoyalty.debits)
          : null;
      }
    }
    const bill = bills.find((row) => row.payment_status !== 'paid') || bills[0] || null;
    return { ...order, items: itemList, table, customer, bill, bills };
  });
}

router.get('/:id', orderReadRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const db = getDatabase();
    const order = parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id));
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (user.role === 'server' && (order as any).user_id !== user.userId) {
      return res.status(403).json({ error: 'Servers can only view their own orders' });
    }

    // Hydrate relations using batchHydrateOrders.
    const [hydrated] = batchHydrateOrders(db, [order]);
    res.json({ order: hydrated });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post('/', orderWriteRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const { table_id, customer_id, type, guest_count, special_instructions, packaging_charge, delivery_charge, service_charge, items, online_platform, external_order_id, tablet_total, auto_settle_aggregator } = body;
    // Carries optional service charge without automatic calculation policy.
    const idempotencyKey = orderIdempotencyKey(req);
    const idempotencyUserId = String((req as any).user.userId);
    const requestHash = idempotencyKey
      ? createHash('sha256').update(JSON.stringify(body)).digest('hex')
      : null;
    // Always use authenticated user ID to ensure correct server visibility and attribution.
    const authenticatedUserId = (req as any).user.userId;

    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'At least one item is required' });
    }

    if (!type || !['dine_in', 'takeaway', 'delivery', 'online'].includes(type)) {
      return res.status(400).json({ error: 'Valid type is required (dine_in, takeaway, delivery, online)' });
    }
    if (guest_count !== undefined && guest_count !== null && (!Number.isSafeInteger(guest_count) || guest_count < 1 || guest_count > 99)) {
      return res.status(400).json({ error: 'guest_count must be a whole number between 1 and 99' });
    }

    let pkgCharge: number;
    let delCharge: number;
    let serviceCharge: number;
    try {
      pkgCharge = normalizeChargeAmount(packaging_charge, 'packaging');
      delCharge = normalizeChargeAmount(delivery_charge, 'delivery');
      serviceCharge = normalizeChargeAmount(service_charge, 'service_charge');
    } catch (error: unknown) {
      const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode
        : 400;
      const message = error instanceof Error ? error.message : 'Invalid charge amount';
      return res.status(statusCode).json({ error: message });
    }

    if (online_platform !== undefined && online_platform !== null && typeof online_platform !== 'string') {
      return res.status(400).json({ error: 'online_platform must be a string' });
    }
    if (external_order_id !== undefined && external_order_id !== null && typeof external_order_id !== 'string') {
      return res.status(400).json({ error: 'external_order_id must be a string' });
    }
    const onlinePlatform = typeof online_platform === 'string' ? online_platform.trim().slice(0, 100) : null;
    const externalOrderId = typeof external_order_id === 'string' ? external_order_id.trim().slice(0, 100) : null;
    const autoSettleAggregator = type === 'online' && auto_settle_aggregator === true;
    let tabletTotalOverride: number | null = null;
    if (tablet_total !== undefined && tablet_total !== null && tablet_total !== '') {
      const parsedTabletTotal = Number(tablet_total);
      if (!Number.isFinite(parsedTabletTotal) || parsedTabletTotal < 0) {
        return res.status(400).json({ error: 'tablet_total must be a non-negative number' });
      }
      tabletTotalOverride = parsedTabletTotal;
    }

    const db = getDatabase();

    try {
      validateOrderNotes(db, special_instructions);
      for (const item of items) {
        validateItemNotes(db, item.special_instructions);
        item.addons = resolveItemAddons(db, item.product_id, item.addons);
      }
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
    const result = withTxn(() => {
      if (idempotencyKey) {
        // Preserve exact replay for pre-user-scoped records whose creator is
        // unavailable. New records never use the `legacy` compatibility owner.
        const prior = db.prepare(`
          SELECT request_hash, response_json
          FROM order_idempotency
          WHERE (user_id = ? OR user_id = 'legacy') AND idempotency_key = ?
          ORDER BY CASE WHEN user_id = ? THEN 0 ELSE 1 END
          LIMIT 1
        `).get(idempotencyUserId, idempotencyKey, idempotencyUserId) as { request_hash: string; response_json: string } | undefined;
        if (prior) {
          if (prior.request_hash !== requestHash) {
            throw Object.assign(new Error('Idempotency-Key was already used for a different order request'), { statusCode: 409 });
          }
          try {
            const response = JSON.parse(prior.response_json);
            return { order: response.order, orderItems: response.order?.items || [], idempotentReplay: true };
          } catch {
            throw Object.assign(new Error('Stored order response is invalid'), { statusCode: 500 });
          }
        }
      }
      // Prevent concurrent dine-in order race on the same table.
      if (type === 'dine_in' && table_id) {
        const existingActive = db.prepare(`
          SELECT id, order_number FROM orders
          WHERE table_id = ? AND status NOT IN ('completed', 'cancelled')
          LIMIT 1
        `).get(table_id) as { id: number; order_number: string } | undefined;
        if (existingActive) {
          throw Object.assign(
            new Error(`Table already has an active order (${existingActive.order_number})`),
            { statusCode: 409, code: 'TABLE_ALREADY_OCCUPIED', active_order_id: existingActive.id },
          );
        }
      }

      // Generate order number inside transaction to prevent race conditions
      const orderNumber = generateOrderNumber();

      // Get settings for tax calculation
      const settings: Record<string, string> = {};
      db.prepare('SELECT key, value FROM settings').all().forEach((row: any) => {
        settings[row.key] = row.value;
      });

      const tenantInfo = {
        country: settings.country || 'IN',
        business_type: settings.business_type || 'restaurant',
        state_code: settings.state_code || '',
        currency: getTenantCurrency(),
        taxes_enabled: settings.taxes_enabled === 'true',
      };
      const chargeCategories = getConfiguredChargeTaxCategories(tenantInfo.country);
      const chargeContext = {
        packaging_charge: pkgCharge,
        delivery_charge: delCharge,
        service_charge: serviceCharge,
        packaging_tax_category_id: chargeCategories.packaging?.categoryId || null,
        delivery_tax_category_id: chargeCategories.delivery?.categoryId || null,
        service_charge_tax_category_id: chargeCategories.service_charge?.categoryId || null,
      };

      const orderResult = db.prepare(`
        INSERT INTO orders (order_number, table_id, customer_id, user_id, type, guest_count, special_instructions,
          packaging_charge, delivery_charge, packaging_tax_category_id, delivery_tax_category_id,
          service_charge, service_charge_tax_category_id, online_platform, external_order_id,
          tab_name, tab_card_last4, tab_preauth_ref, is_rush, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `).run(orderNumber, table_id || null, customer_id || null, authenticatedUserId, type, guest_count || null,
        special_instructions || null, pkgCharge, delCharge,
        chargeContext.packaging_tax_category_id, chargeContext.delivery_tax_category_id,
        serviceCharge, chargeContext.service_charge_tax_category_id,
        onlinePlatform || null, externalOrderId || null,
        req.body?.tab_name ? String(req.body.tab_name).trim().slice(0, 60) : null,
        req.body?.tab_card_last4 ? String(req.body.tab_card_last4).trim().slice(0, 4) : null,
        req.body?.tab_preauth_ref ? String(req.body.tab_preauth_ref).trim().slice(0, 64) : null,
        req.body?.is_rush ? 1 : 0,
        now(), now());

      const orderId = orderResult.lastInsertRowid;

      let subtotal = 0;
      let totalTax = 0;
      let exclusiveTax = 0;
      const allTaxBreakdowns: any[] = [];
      const allTaxSnapshots: (string | null)[] = [];
      const customer = customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(customer_id) as any : null;

function normalizeCourse(course: any): 'beverage' | 'appetizer' | 'main' | 'dessert' {
  if (typeof course === 'string' && ['beverage', 'appetizer', 'main', 'dessert'].includes(course.toLowerCase())) {
    return course.toLowerCase() as any;
  }
  return 'main';
}

function normalizeFiringStatus(status: any): 'held' | 'fired' {
  if (typeof status === 'string' && status.toLowerCase() === 'held') {
    return 'held';
  }
  return 'fired';
}

function resolveScheduledUnitPrice(
  db: ReturnType<typeof getDatabase>,
  product: any,
  orderType: string,
  basePrice: number,
): number {
  try {
    const d = new Date();
    const dayBit = 1 << d.getDay();
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const schedules = db.prepare('SELECT * FROM price_schedules WHERE is_active = 1').all() as any[];
    let bestDiscount = 0;
    for (const s of schedules) {
      if ((Number(s.day_of_week_mask) & dayBit) === 0) continue;
      if (s.channel !== 'all' && s.channel !== orderType) continue;
      if (hhmm < s.start_time || hhmm > s.end_time) continue;
      if (s.product_id && s.product_id !== product.id) continue;
      if (s.category_id && s.category_id !== product.category_id) continue;
      const pct = Number(s.discount_percent) || 0;
      if (pct > bestDiscount) bestDiscount = pct;
    }
    if (bestDiscount > 0 && bestDiscount <= 100) {
      return Math.max(0, Math.round(basePrice * (1 - bestDiscount / 100) * 100) / 100);
    }
  } catch { /* price_schedules table unavailable */ }
  return basePrice;
}

      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, product_sku, unit_price, quantity, inventory_deducted_quantity,
          subtotal, tax_amount, tax_breakdown, tax_snapshot, tax_type, discount_amount, total, variant_selection,
          modifier_selection, special_instructions, status, course, firing_status, fired_at, seat_number, is_open_price, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)
      `);

      const trackedProductDemand = new Map<string, { name: string; quantity: number }>();
      for (const item of items) {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.product_id) as any;
        if (!product) {
          throw new Error(`Product ${item.product_id} not found`);
        }

        const isOpenPrice = Boolean(product.allow_open_price) && typeof item.unit_price === 'number' && Number.isFinite(item.unit_price) && item.unit_price >= 0;
        const unitPrice = isOpenPrice ? item.unit_price : resolveScheduledUnitPrice(db, product, type, parseFloat(product.price));
        const seatNumber = Number.isInteger(item.seat_number) && item.seat_number >= 1 && item.seat_number <= 99 ? item.seat_number : null;
        const quantity = item.quantity;
        // Item discounts are applied via dedicated discount routes, not creation.
        const itemDiscount = 0;

        // Validate quantity and price
        validateProductQuantity(product, quantity);
        if (product.track_inventory) {
          const demand = trackedProductDemand.get(product.id);
          if (demand) demand.quantity += quantity;
          else trackedProductDemand.set(product.id, { name: product.name, quantity });
        }
        if (unitPrice < 0 || !Number.isFinite(unitPrice)) {
          throw new Error(`Invalid price for ${product.name}: must be a non-negative number`);
        }

        let itemSubtotal = unitPrice * quantity;
        if (item.addons && Array.isArray(item.addons)) {
          for (const addon of item.addons) {
            if (!addon) continue;
            if (addon.quantity !== undefined) {
              if (typeof addon.quantity !== 'number' || !Number.isInteger(addon.quantity) || addon.quantity <= 0) {
                throw new Error(`Invalid add-on quantity for ${addon.name || 'addon'}: must be a positive integer`);
              }
            }
            const addonQty = addon.quantity || 1;
            itemSubtotal += (addon.price || 0) * addonQty * quantity;
          }
        }
        itemSubtotal = Math.max(0, itemSubtotal - itemDiscount);

        const taxResult = calculateItemTax(tenantInfo, product, itemSubtotal, customer);

        totalTax += taxResult.tax_amount;
        if (taxResult.tax_type !== 'inclusive') {
          exclusiveTax += taxResult.tax_amount;
        }
        if (taxResult.tax_breakdown) {
          allTaxBreakdowns.push(taxResult.tax_breakdown);
        }
        const itemTaxSnapshotJson = taxResult.tax_snapshot ? JSON.stringify(taxResult.tax_snapshot) : null;
        allTaxSnapshots.push(itemTaxSnapshotJson);

        const itemTotal = itemSubtotal + (taxResult.tax_type === 'inclusive' ? 0 : taxResult.tax_amount);
        subtotal += itemSubtotal;

        const itemCreatedAt = now();
        const itemCourse = normalizeCourse(item.course);
        const itemFiringStatus = normalizeFiringStatus(item.firing_status);
        const itemFiredAt = itemFiringStatus === 'fired' ? itemCreatedAt : null;

        const insertItemResult = insertItem.run(
          orderId, product.id, product.name, product.sku, unitPrice, quantity, product.track_inventory ? quantity : 0,
          itemSubtotal, taxResult.tax_amount, JSON.stringify(taxResult.tax_breakdown), itemTaxSnapshotJson,
          taxResult.tax_type, itemDiscount, itemTotal,
          JSON.stringify(item.variant_selection || null),
          JSON.stringify(item.modifier_selection || null),
          item.special_instructions || null,
          itemCourse, itemFiringStatus, itemFiredAt, seatNumber, isOpenPrice ? 1 : 0,
          itemCreatedAt, itemCreatedAt
        );
        insertOrderItemAddons(db, insertItemResult.lastInsertRowid, item.addons, itemCreatedAt);

      }

      const deductTrackedProduct = db.prepare(`
        UPDATE products
        SET stock_quantity = stock_quantity - ?, updated_at = ?
        WHERE id = ? AND track_inventory = 1 AND stock_quantity >= ?
      `);
      for (const [productId, demand] of trackedProductDemand) {
        const result = deductTrackedProduct.run(demand.quantity, now(), productId, demand.quantity);
        if (result.changes !== 1) {
          throw Object.assign(new Error(`Insufficient stock for ${demand.name}: need ${demand.quantity}`), { statusCode: 409 });
        }
        const auto86 = db.prepare("UPDATE products SET is_active = 0, updated_at = ? WHERE id = ? AND track_inventory = 1 AND auto_86_on_zero = 1 AND stock_quantity <= 0").run(now(), productId);
        if (auto86.changes > 0) {
          notifyKdsUpdate();
        }
      }

      const ingredientInventory = deductIngredientsForOrderItems(items, orderNumber, false);
      if (!ingredientInventory.success) {
        const shortages = ingredientInventory.insufficientIngredients
          .map((item) => `${item.ingredientName}: need ${item.requiredStock}, available ${item.availableStock}`)
          .join('; ');
        throw Object.assign(new Error(`Insufficient ingredient stock: ${shortages}`), { statusCode: 409 });
      }

      const chargeTaxes = calculateConfiguredChargeTaxes(tenantInfo, chargeContext, customer);
      const currency = getTenantCurrency();
      const decimals = getCurrencyFractionDigits(currency);
      const minorFactor = getCurrencyMinorUnitFactor(currency);
      const taxRollup = combineItemAndChargeTaxes({
        itemTaxAmount: totalTax,
        itemExclusiveTaxAmount: exclusiveTax,
        itemBreakdowns: allTaxBreakdowns,
        itemSnapshots: allTaxSnapshots,
        itemTaxRatio: 1,
        chargeTaxes,
        minorFactor,
      });
      const preRoundTotal = new Decimal(subtotal)
        .plus(taxRollup.exclusiveTaxAmount)
        .plus(delCharge)
        .plus(pkgCharge)
        .plus(serviceCharge);
      const computedTotal = preRoundTotal.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      let finalTotal = computedTotal;
      let finalDiscountAmount = 0;
      let finalDiscountType: string | null = null;
      let finalDiscountValue: number | null = null;
      let finalDiscountReason: string | null = null;
      let finalServiceCharge = serviceCharge;
      const roundOff = 0;

      if (type === 'online' && tabletTotalOverride !== null) {
        const targetTotal = new Decimal(tabletTotalOverride).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
        const delta = new Decimal(targetTotal).minus(computedTotal).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
        if (delta < 0) {
          finalDiscountAmount = Math.abs(delta);
          finalDiscountType = 'fixed';
          finalDiscountValue = Math.abs(delta);
          finalDiscountReason = 'Aggregator tablet adjustment';
        } else if (delta > 0) {
          finalServiceCharge = new Decimal(serviceCharge).plus(delta).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
        }
        finalTotal = targetTotal;
      }

      const initialStatus = autoSettleAggregator ? 'preparing' : 'pending';
      db.prepare(`
        UPDATE orders SET subtotal = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?,
          discount_amount = ?, discount_type = ?, discount_value = ?, discount_reason = ?,
          service_charge = ?, total = ?, round_off = ?, status = ?, updated_at = ? WHERE id = ?
      `).run(
        subtotal, taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns),
        taxRollup.snapshotJson,
        finalDiscountAmount, finalDiscountType, finalDiscountValue, finalDiscountReason,
        finalServiceCharge, finalTotal, roundOff, initialStatus, now(), orderId,
      );

      let settledBill: any = null;
      if (autoSettleAggregator) {
        const billNumber = generateBillNumber();
        const paidAt = now();
        const paymentMethod = (onlinePlatform && onlinePlatform.trim()) ? onlinePlatform.trim().toLowerCase() : 'aggregator';
        const paymentDetails = JSON.stringify([{
          method: paymentMethod,
          amount: finalTotal,
          timestamp: paidAt,
        }]);
        const billInsert = db.prepare(`
          INSERT INTO bills (
            bill_number, order_id, customer_id, subtotal, tax_amount, tax_breakdown, tax_snapshot,
            discount_amount, discount_type, discount_value, discount_reason,
            delivery_charge, packaging_charge, service_charge, round_off, total,
            paid_amount, balance, payment_status, payment_details, paid_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'paid', ?, ?, ?, ?)
        `).run(
          billNumber, orderId, customer_id || null, subtotal, taxRollup.taxAmount,
          JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson,
          finalDiscountAmount, finalDiscountType, finalDiscountValue, finalDiscountReason,
          delCharge, pkgCharge, finalServiceCharge, roundOff, finalTotal,
          finalTotal, paymentDetails, paidAt, paidAt, paidAt,
        );
        settledBill = parseRowJson(db.prepare('SELECT * FROM bills WHERE id = ?').get(billInsert.lastInsertRowid));
      }

      if (table_id && type === 'dine_in') {
        db.prepare("UPDATE tables SET status = 'occupied', updated_at = ? WHERE id = ?").run(now(), table_id);
      }

      const order = parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)) as any;
      const orderItems = attachEffectiveAddons(db, db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId).map(parseItemJson) as any[]);
      const response = { order: Object.assign({}, order, { items: orderItems }), ...(settledBill ? { bill: settledBill } : {}) };
      if (idempotencyKey && requestHash) {
        db.prepare('INSERT INTO order_idempotency (user_id, idempotency_key, request_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(idempotencyUserId, idempotencyKey, requestHash, JSON.stringify(response), now());
      }
      return { order, orderItems, bill: settledBill, idempotentReplay: false };
    });

    if (!result.idempotentReplay) {
      notifyKdsUpdate();
      if (result.bill) {
        notifyOrderUpdated();
      }
      cloudSync.recordOrderChanged(result.order.id, 'order.created');

      if (customer_id) {
        try {
          syncCustomerTagCounts(db, customer_id, items);
        } catch (err) {
          console.error('[Orders] Tag sync failed:', err);
        }
      }
    }

    res.status(result.idempotentReplay ? 200 : 201).json({
      order: Object.assign({}, result.order, { items: result.orderItems }),
      ...(result.bill ? { bill: result.bill } : {}),
    });
  } catch (error: any) {
    console.error('[Orders] Create error:', error);
    console.error("[API] Internal error:", error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
  }
});

router.post('/:id/items', orderWriteRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const body = req.body || {};
    const { items, special_instructions } = body;
    const idempotencyKey = orderIdempotencyKey(req);
    const idempotencyUserId = String((req as any).user.userId);
    const requestHash = idempotencyKey
      ? createHash('sha256').update(JSON.stringify({ order_id: req.params.id, items, special_instructions })).digest('hex')
      : null;

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const authUser = (req as any).user;
    if (authUser?.role === 'server' && order.user_id !== authUser.userId && order.type !== 'dine_in') {
      return res.status(403).json({ error: 'Servers can only modify their own non-dine-in orders' });
    }

    // Return stored idempotent replay if already processed.
    if (idempotencyKey && requestHash) {
      const replayResponse = getStoredOrderReplay(db, idempotencyUserId, idempotencyKey, requestHash);
      if (replayResponse) return res.json(replayResponse);
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one item is required' });
    }

    // Get settings
    const settings: Record<string, string> = {};
    db.prepare('SELECT key, value FROM settings').all().forEach((row: any) => {
      settings[row.key] = row.value;
    });

    const tenantInfo = {
      country: settings.country || 'IN',
      business_type: settings.business_type || 'restaurant',
      state_code: settings.state_code || '',
      currency: getTenantCurrency(),
      taxes_enabled: settings.taxes_enabled === 'true',
    };

    const result = withTxn(() => {
      // Re-fetch and re-validate order state inside transaction to prevent concurrency races.
      const currentOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
      if (!currentOrder) {
        throw Object.assign(new Error('Order not found'), { statusCode: 404 });
      }
      if (authUser?.role === 'server' && currentOrder.user_id !== authUser.userId) {
        throw Object.assign(new Error('Servers can only modify their own orders'), { statusCode: 403 });
      }

      // Re-check idempotency under transaction lock.
      if (idempotencyKey && requestHash) {
        const replayResponse = getStoredOrderReplay(db, idempotencyUserId, idempotencyKey, requestHash);
        if (replayResponse) return { replayResponse };
      }

      if (db.prepare('SELECT 1 FROM bills WHERE order_id = ? AND split_group_id IS NOT NULL LIMIT 1').get(req.params.id)) {
        throw Object.assign(new Error('Items cannot be changed after a check has been split'), { statusCode: 409 });
      }
      if (['completed', 'cancelled'].includes(currentOrder.status)) {
        throw Object.assign(new Error('Cannot add items to a completed or cancelled order'), { statusCode: 400 });
      }

      try {
        for (const item of items) {
          validateItemNotes(db, item.special_instructions);
          item.addons = resolveItemAddons(db, item.product_id, item.addons);
        }
        if (special_instructions !== undefined) {
          validateOrderNotes(db, special_instructions);
        }
      } catch (err: unknown) {
        throw Object.assign(new Error(err instanceof Error ? err.message : 'Invalid order item'), { statusCode: 400 });
      }

      const customer = currentOrder.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(currentOrder.customer_id) as any : null;
      const isLocalQrOrder = String(currentOrder.special_instructions || '').startsWith('[QR Self-Order]');
      const isQrOrder = isLocalQrOrder || currentOrder.online_platform === 'cloud_qr';
      const deferInventoryUntilAcceptance = isQrOrder && currentOrder.status === 'pending';
      const trackedProductDemand = new Map<string, { name: string; quantity: number }>();

function normalizeCourse(course: any): 'beverage' | 'appetizer' | 'main' | 'dessert' {
  if (typeof course === 'string' && ['beverage', 'appetizer', 'main', 'dessert'].includes(course.toLowerCase())) {
    return course.toLowerCase() as any;
  }
  return 'main';
}

function normalizeFiringStatus(status: any): 'held' | 'fired' {
  if (typeof status === 'string' && status.toLowerCase() === 'held') {
    return 'held';
  }
  return 'fired';
}

function resolveScheduledUnitPrice(
  db: ReturnType<typeof getDatabase>,
  product: any,
  orderType: string,
  basePrice: number,
): number {
  try {
    const d = new Date();
    const dayBit = 1 << d.getDay();
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const schedules = db.prepare('SELECT * FROM price_schedules WHERE is_active = 1').all() as any[];
    let bestDiscount = 0;
    for (const s of schedules) {
      if ((Number(s.day_of_week_mask) & dayBit) === 0) continue;
      if (s.channel !== 'all' && s.channel !== orderType) continue;
      if (hhmm < s.start_time || hhmm > s.end_time) continue;
      if (s.product_id && s.product_id !== product.id) continue;
      if (s.category_id && s.category_id !== product.category_id) continue;
      const pct = Number(s.discount_percent) || 0;
      if (pct > bestDiscount) bestDiscount = pct;
    }
    if (bestDiscount > 0 && bestDiscount <= 100) {
      return Math.max(0, Math.round(basePrice * (1 - bestDiscount / 100) * 100) / 100);
    }
  } catch { /* price_schedules table unavailable */ }
  return basePrice;
}

      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, product_sku, unit_price, quantity, inventory_deducted_quantity,
          subtotal, tax_amount, tax_breakdown, tax_snapshot, tax_type, discount_amount, total, variant_selection,
          modifier_selection, special_instructions, status, course, firing_status, fired_at, seat_number, is_open_price, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const item of items) {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.product_id) as any;
        if (!product) {
          throw new Error(`Product ${item.product_id} not found`);
        }

        const isOpenPrice = Boolean(product.allow_open_price) && typeof item.unit_price === 'number' && Number.isFinite(item.unit_price) && item.unit_price >= 0;
        const unitPrice = isOpenPrice ? item.unit_price : resolveScheduledUnitPrice(db, product, currentOrder.type || 'takeaway', parseFloat(product.price));
        const seatNumber = Number.isInteger(item.seat_number) && item.seat_number >= 1 && item.seat_number <= 99 ? item.seat_number : null;
        const quantity = item.quantity;
        // Item discounts are applied via dedicated discount routes, not creation.
        const itemDiscount = 0;

        // Validate quantity and price
        validateProductQuantity(product, quantity);
        if (product.track_inventory && !deferInventoryUntilAcceptance) {
          const demand = trackedProductDemand.get(product.id);
          if (demand) demand.quantity += quantity;
          else trackedProductDemand.set(product.id, { name: product.name, quantity });
        }
        if (unitPrice < 0 || !Number.isFinite(unitPrice)) {
          throw new Error(`Invalid price for ${product.name}: must be a non-negative number`);
        }

        let itemSubtotal = unitPrice * quantity;
        if (item.addons && Array.isArray(item.addons)) {
          for (const addon of item.addons) {
            if (!addon) continue;
            if (addon.quantity !== undefined) {
              if (typeof addon.quantity !== 'number' || !Number.isInteger(addon.quantity) || addon.quantity <= 0) {
                throw new Error(`Invalid add-on quantity for ${addon.name || 'addon'}: must be a positive integer`);
              }
            }
            const addonQty = addon.quantity || 1;
            itemSubtotal += (addon.price || 0) * addonQty * quantity;
          }
        }
        itemSubtotal = Math.max(0, itemSubtotal - itemDiscount);

        const taxResult = calculateItemTax(tenantInfo, product, itemSubtotal, customer);
        const itemTotal = itemSubtotal + (taxResult.tax_type === 'inclusive' ? 0 : taxResult.tax_amount);
        const itemTaxSnapshotJson = taxResult.tax_snapshot ? JSON.stringify(taxResult.tax_snapshot) : null;

        const itemCreatedAt = now();
        const itemCourse = normalizeCourse(item.course);
        const itemFiringStatus = normalizeFiringStatus(item.firing_status);
        const itemFiredAt = itemFiringStatus === 'fired' ? itemCreatedAt : null;

        const insertItemResult = insertItem.run(
          req.params.id, product.id, product.name, product.sku, unitPrice, quantity,
          product.track_inventory && !deferInventoryUntilAcceptance ? quantity : 0,
          itemSubtotal, taxResult.tax_amount, JSON.stringify(taxResult.tax_breakdown), itemTaxSnapshotJson,
          taxResult.tax_type, itemDiscount, itemTotal,
          JSON.stringify(item.variant_selection || null),
          JSON.stringify(item.modifier_selection || null),
          item.special_instructions || null,
          itemCourse, itemFiringStatus, itemFiredAt, seatNumber, isOpenPrice ? 1 : 0,
          itemCreatedAt, itemCreatedAt
        );
        insertOrderItemAddons(db, insertItemResult.lastInsertRowid, item.addons, itemCreatedAt);
      }

      if (!deferInventoryUntilAcceptance) {
        const deductTrackedProduct = db.prepare(`
          UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = ?
          WHERE id = ? AND track_inventory = 1 AND stock_quantity >= ?
        `);
        for (const [productId, demand] of trackedProductDemand) {
          const result = deductTrackedProduct.run(demand.quantity, now(), productId, demand.quantity);
          if (result.changes !== 1) {
            throw Object.assign(new Error(`Insufficient stock for ${demand.name}: need ${demand.quantity}`), { statusCode: 409 });
          }
        }

        const orderItemsForInventory = db.prepare(`
          SELECT product_id, quantity FROM order_items
          WHERE order_id = ? AND status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')
        `).all(req.params.id) as { product_id: string; quantity: number }[];
        const ingredientInventory = deductIngredientsForOrderItems(orderItemsForInventory, currentOrder.order_number, false);
        if (!ingredientInventory.success) {
          const shortages = ingredientInventory.insufficientIngredients
            .map((ingredient) => `${ingredient.ingredientName}: need ${ingredient.requiredStock}, available ${ingredient.availableStock}`)
            .join('; ');
          throw Object.assign(new Error(`Insufficient ingredient stock: ${shortages}`), { statusCode: 409 });
        }
      }

      // BUG #3 FIX: Filter out cancelled items from total recalculation
      const activeItems = db.prepare("SELECT * FROM order_items WHERE order_id = ? AND status != 'cancelled'").all(req.params.id) as any[];
      let subtotal = 0;
      let totalTax = 0;
      let exclusiveTax = 0;
      const allTaxBreakdowns: any[] = [];
      const allTaxSnapshots: (string | null)[] = [];
      for (const item of activeItems) {
        subtotal += item.subtotal;
        totalTax += item.tax_amount;
        if (item.tax_type !== 'inclusive') {
          exclusiveTax += item.tax_amount;
        }
        if (item.tax_breakdown) {
          try {
            const breakdown = JSON.parse(item.tax_breakdown);
            if (Array.isArray(breakdown)) allTaxBreakdowns.push(breakdown);
          } catch { }
        }
        allTaxSnapshots.push(item.tax_snapshot || null);
      }

      // BUG #12 FIX: Preserve order-level discount (scale percentage proportionally)
      const currency = getTenantCurrency();
      const decimals = getCurrencyFractionDigits(currency);
      const minorFactor = getCurrencyMinorUnitFactor(currency);
      const existingDiscountAmount = currentOrder.discount_amount || 0;
      let newDiscountAmount = existingDiscountAmount;
      if (existingDiscountAmount > 0 && currentOrder.subtotal > 0) {
        if (currentOrder.discount_type === 'percentage') {
          const pct = currentOrder.discount_value || 0;
          newDiscountAmount = new Decimal(subtotal)
            .times(pct)
            .dividedBy(100)
            .toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
            .toNumber();
        }
        // amount type: keep same value
      }

      const discountedSubtotal = Math.max(0, new Decimal(subtotal).minus(newDiscountAmount).toNumber());
      let newTaxAmount = totalTax;
      let newExclusiveTax = exclusiveTax;
      let taxRatio = 1;
      if (newDiscountAmount > 0 && subtotal > 0) {
        taxRatio = new Decimal(discountedSubtotal).dividedBy(subtotal).toNumber();
        newTaxAmount = new Decimal(totalTax).times(taxRatio).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
        newExclusiveTax = new Decimal(exclusiveTax).times(taxRatio).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      }

      const chargeTaxes = calculateConfiguredChargeTaxes(tenantInfo, currentOrder, customer);
      const taxRollup = combineItemAndChargeTaxes({
        itemTaxAmount: newTaxAmount,
        itemExclusiveTaxAmount: newExclusiveTax,
        itemBreakdowns: allTaxBreakdowns,
        itemSnapshots: allTaxSnapshots,
        itemTaxRatio: taxRatio,
        chargeTaxes,
        minorFactor,
      });
      const preRoundTotal = new Decimal(discountedSubtotal)
        .plus(taxRollup.exclusiveTaxAmount)
        .plus(currentOrder.delivery_charge || 0)
        .plus(currentOrder.packaging_charge || 0)
        .plus(currentOrder.service_charge || 0);
      const total = preRoundTotal.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      const roundOff = 0;

      // Update order totals and optionally update order-level notes
      if (special_instructions !== undefined) {
        const requestedNotes = String(special_instructions || '').replace(/^\[QR Self-Order\]\s*/, '').trim();
        const storedNotes = isLocalQrOrder
          ? `[QR Self-Order]${requestedNotes ? ` ${requestedNotes}` : ''}`
          : special_instructions || null;
        db.prepare(`
          UPDATE orders SET subtotal = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, discount_amount = ?, total = ?, round_off = ?, special_instructions = ?, updated_at = ? WHERE id = ?
        `).run(subtotal, taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, newDiscountAmount, total, roundOff, storedNotes, now(), req.params.id);
      } else {
        db.prepare(`
          UPDATE orders SET subtotal = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, discount_amount = ?, total = ?, round_off = ?, updated_at = ? WHERE id = ?
        `).run(subtotal, taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, newDiscountAmount, total, roundOff, now(), req.params.id);
      }

      // BUG #4 FIX: Sync bill if it exists (add-items didn't update the bill)
      const existingBill = db.prepare("SELECT * FROM bills WHERE order_id = ? AND payment_status != 'paid'").get(req.params.id) as any;
      if (existingBill) {
        const pack = getActiveCountryPack(tenantInfo.country);
        const { total: billTotal, adjustment: billRoundOff } = applyPayableRounding(total, pack, currency);
        const newBillBalance = Math.max(0, billTotal - (existingBill.paid_amount || 0));
        db.prepare(`UPDATE bills SET total = ?, balance = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, discount_amount = ?, service_charge = ?, round_off = ?, updated_at = ? WHERE id = ?`)
          .run(billTotal, newBillBalance, taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, newDiscountAmount, currentOrder.service_charge || 0, billRoundOff, now(), existingBill.id);
      }

      const updatedOrder = parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)) as any;
      const updatedItems = attachEffectiveAddons(db, db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(req.params.id).map(parseItemJson) as any[]);
      const response = { order: Object.assign({}, updatedOrder, { items: updatedItems }) };
      if (idempotencyKey && requestHash) {
        db.prepare('INSERT INTO order_idempotency (user_id, idempotency_key, request_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(idempotencyUserId, idempotencyKey, requestHash, JSON.stringify(response), now());
      }
      return { updatedOrder, updatedItems, replayResponse: null };
    });

    if (result.replayResponse) return res.json(result.replayResponse);
    cloudSync.recordOrderChanged(req.params.id as string, 'order.updated');
    notifyKdsUpdate();

    res.json({ order: Object.assign({}, result.updatedOrder, { items: result.updatedItems }) });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
  }
});

router.patch('/:id/status', orderWriteRateLimit, requireRole(...ROLE_ACCESS.orderStatus), (req: Request, res: Response) => {
  try {
    const { status, reason, override_pin, free_table } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'Status is required' });
    }

    const validStatuses = ['preparing', 'ready', 'served', 'completed', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Use: ${validStatuses.join(', ')}` });
    }

    // reason is optional for cancellation

    const db = getDatabase();
    // Validate order existence before beginning authoritative transaction.
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const nowStr = now();

    const { updatedOrder, orderItems, table, changed } = withTxn(() => {
      const currentOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
      if (!currentOrder) {
        throw Object.assign(new Error('Order not found'), { statusCode: 404 });
      }

      const authUser = (req as any).user;
      const currentUser = authUser?.userId
        ? db.prepare('SELECT role, is_active FROM users WHERE id = ?').get(authUser.userId) as { role: string; is_active: number } | undefined
        : undefined;
      if (!currentUser || currentUser.is_active !== 1 || !hasRole(currentUser.role, ROLE_ACCESS.orderStatus)) {
        throw Object.assign(new Error('Insufficient permissions'), { statusCode: 403 });
      }
      if (currentUser.role === 'server' && String(currentOrder.user_id) !== String(authUser.userId)) {
        throw Object.assign(new Error('Servers can only modify their own orders'), { statusCode: 403 });
      }

      if (currentOrder.status === status) {
        // Idempotent same-state request for order
        const items = attachEffectiveAddons(db, db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(req.params.id).map(parseItemJson) as any[]);
        const tableRow = currentOrder.table_id ? db.prepare('SELECT * FROM tables WHERE id = ?').get(currentOrder.table_id) as any : null;
        const tableObj = tableRow ? { ...tableRow, name: tableRow.number } : null;
        return { updatedOrder: parseRowJson(currentOrder), orderItems: items, table: tableObj, changed: false };
      }

      const VALID_TRANSITIONS: Record<string, string[]> = {
        pending: ['preparing', 'ready', 'served', 'completed', 'cancelled'],
        preparing: ['ready', 'served', 'completed', 'cancelled'],
        ready: ['served', 'completed', 'cancelled'],
        served: ['completed', 'cancelled'],
        completed: [],
        cancelled: [],
      };

      const allowedTargets = VALID_TRANSITIONS[currentOrder.status] || [];
      if (!allowedTargets.includes(status)) {
        throw Object.assign(new Error(`Cannot transition order status from '${currentOrder.status}' to '${status}'`), { statusCode: 400 });
      }

      if (status === 'cancelled') {
        const minorFactor = getCurrencyMinorUnitFactor(getTenantCurrency());
        const outstandingPaidBills = db.prepare(`
          SELECT b.id, b.paid_amount, COALESCE(SUM(r.amount_cents), 0) AS refunded_cents
          FROM bills b
          LEFT JOIN refunds r ON r.bill_id = b.id
          WHERE b.order_id = ?
          GROUP BY b.id
        `).all(req.params.id) as { id: number; paid_amount: number; refunded_cents: number }[];
        const hasOutstandingPayment = outstandingPaidBills.some((bill) =>
          Math.round(Number(bill.paid_amount || 0) * minorFactor) > Number(bill.refunded_cents || 0));
        if (hasOutstandingPayment) {
          throw Object.assign(
            new Error('Refund all collected payments before cancelling this order. Record refunds from the bill first.'),
            { statusCode: 409 },
          );
        }
      }

      // Cancellation authorization is based on the same transaction-local
      // order and item snapshot that will be mutated below.
      const hasItemsInProgress = db.prepare(`
        SELECT 1 FROM order_items
        WHERE order_id = ? AND status IN ('preparing', 'ready', 'served', 'completed')
        LIMIT 1
      `).get(req.params.id) !== undefined;
      const statusOrder = ['pending', 'preparing', 'ready', 'served', 'completed'];
      const currentStatusIndex = statusOrder.indexOf(currentOrder.status);
      const requiresOverride = (currentStatusIndex > 0 || hasItemsInProgress) && status === 'cancelled';

      let approverUserId: string | null = null;
      if (requiresOverride) {
        if (!override_pin) {
          throw Object.assign(new Error('Manager PIN required to cancel order in progress'), { statusCode: 400 });
        }

        const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
        // Rate-limit cancellation attempts per client.
        const rateLimitKey = `pin:${clientIp}:order-cancel`;
        if (!checkPinRateLimit(rateLimitKey)) {
          throw Object.assign(new Error('Too many PIN attempts. Try again in 15 minutes.'), { statusCode: 429 });
        }

        const user = db.prepare(`SELECT * FROM users WHERE is_active = 1 AND pin_hash IS NOT NULL AND role IN (${OWNER_MANAGER_ROLE_PLACEHOLDERS})`)
          .all(...ROLE_ACCESS.ownerManager)
          .find((u: any) => verifyPin(u.pin_hash, override_pin)) as any;

        if (!user) {
          throw Object.assign(new Error('Invalid manager PIN'), { statusCode: 403 });
        }
        approverUserId = user.id;
      }

      switch (status) {
        case 'preparing':
          // Guest QR orders are requests until staff accept them. Both local
          // and Cloud QR sources reserve recipe and tracked-product stock at
          // this transition, not when the guest submits the request.
          if (String(currentOrder.special_instructions || '').startsWith('[QR Self-Order]') || currentOrder.online_platform === 'cloud_qr') {
            const qrItems = db.prepare(
              'SELECT id, product_id, quantity FROM order_items WHERE order_id = ?'
            ).all(req.params.id) as { id: number; product_id: string; quantity: number }[];
            const inventoryResult = deductIngredientsForOrderItems(
              qrItems.map(({ product_id, quantity }) => ({ product_id, quantity })),
              currentOrder.order_number,
              false,
            );
            if (!inventoryResult.success) {
              const shortages = inventoryResult.insufficientIngredients
                .map((item) => `${item.ingredientName}: need ${item.requiredStock}, available ${item.availableStock}`)
                .join('; ');
              throw Object.assign(
                new Error(`Cannot accept QR order because ingredient stock is insufficient. ${shortages}`),
                { statusCode: 409 }
              );
            }

            const trackedDemand = new Map<string, number>();
            for (const item of qrItems) {
              const product = db.prepare('SELECT is_active, deleted_at, track_inventory FROM products WHERE id = ?').get(item.product_id) as any;
              if (!product || product.is_active !== 1 || product.deleted_at || product.track_inventory === null) {
                throw Object.assign(new Error('Cannot accept QR order because a mapped product is no longer available.'), { statusCode: 409 });
              }
              if (product.track_inventory === 1) {
                trackedDemand.set(item.product_id, (trackedDemand.get(item.product_id) || 0) + item.quantity);
              }
            }

            for (const [productId, quantity] of trackedDemand) {
              const deducted = db.prepare(`
                UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = ?
                WHERE id = ? AND track_inventory = 1 AND is_active = 1 AND deleted_at IS NULL AND stock_quantity >= ?
              `).run(quantity, nowStr, productId, quantity);
              if (deducted.changes !== 1) {
                throw Object.assign(new Error('Cannot accept QR order because tracked product stock is insufficient.'), { statusCode: 409 });
              }
              db.prepare('UPDATE order_items SET inventory_deducted_quantity = quantity WHERE order_id = ? AND product_id = ?')
                .run(req.params.id, productId);
            }
          }
          db.prepare('UPDATE orders SET status = ?, cooking_started_at = ?, updated_at = ? WHERE id = ?')
            .run(status, nowStr, nowStr, req.params.id);
          if (currentOrder.table_id) {
            db.prepare("UPDATE tables SET status = 'occupied', updated_at = ? WHERE id = ?")
              .run(nowStr, currentOrder.table_id);
          }
          break;

        case 'ready':
          db.prepare('UPDATE orders SET status = ?, ready_at = ?, updated_at = ? WHERE id = ?')
            .run(status, nowStr, nowStr, req.params.id);
          break;

        case 'served':
          db.prepare('UPDATE orders SET status = ?, served_at = ?, updated_at = ? WHERE id = ?')
            .run(status, nowStr, nowStr, req.params.id);
          break;

        case 'completed':
          db.prepare('UPDATE orders SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?')
            .run(status, nowStr, nowStr, req.params.id);
          db.prepare(`
            UPDATE order_items SET status = 'served', updated_at = ?
            WHERE order_id = ? AND status IN ('pending', 'preparing', 'ready')
          `).run(nowStr, req.params.id);
          if (currentOrder.table_id) {
            db.prepare("UPDATE tables SET status = 'available', updated_at = ? WHERE id = ?")
              .run(nowStr, currentOrder.table_id);
          }
          break;

        case 'cancelled': {
          // Select only items eligible for restocking (exclude already cancelled, voided, or accounting adjustments)
          const eligibleItems = db.prepare(`
            SELECT * FROM order_items
            WHERE order_id = ? AND status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')
          `).all(req.params.id) as any[];

          for (const item of eligibleItems) {
            const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.product_id) as any;
            if (product && item.inventory_deducted_quantity > 0) {
              db.prepare('UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?')
                .run(item.inventory_deducted_quantity, nowStr, product.id);
            }
          }

          // Restore raw ingredients if recipes are configured for these products
          restoreIngredientsForOrderItems(eligibleItems, currentOrder.order_number, 'Order Cancellation');

          db.prepare(`
            UPDATE order_items SET status = 'cancelled', updated_at = ?
            WHERE order_id = ? AND status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')
          `).run(nowStr, req.params.id);

          db.prepare('UPDATE orders SET status = ?, cancelled_at = ?, cancellation_reason = ?, updated_at = ? WHERE id = ?')
            .run(status, nowStr, reason, nowStr, req.params.id);
          // Only free table if explicitly requested (default: true for backward compatibility)
          if (currentOrder.table_id && free_table !== false) {
            db.prepare("UPDATE tables SET status = 'available', updated_at = ? WHERE id = ?")
              .run(nowStr, currentOrder.table_id);
          }

          recordAudit({
            action: 'order_cancel',
            entity_type: 'order',
            entity_id: String(req.params.id),
            before_json: JSON.stringify({ status: currentOrder.status, total: currentOrder.total, items_count: eligibleItems.length }),
            after_json: JSON.stringify({ status: 'cancelled', total: currentOrder.total, reason: reason || null }),
            reason: reason || 'Order cancelled',
            actor_user_id: (req as any).user?.id || (req as any).user?.userId || null,
            actor_role: (req as any).user?.role || null,
            approver_user_id: approverUserId,
            ip: req.ip || req.socket.remoteAddress || null,
            severity: 'warn',
          }, db);
          break;
        }
      }

      const updatedOrder = parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)) as any;
      const orderItems = attachEffectiveAddons(db, db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(req.params.id).map(parseItemJson) as any[]);
      const tableRow2 = updatedOrder.table_id ? db.prepare('SELECT * FROM tables WHERE id = ?').get(updatedOrder.table_id) as any : null;
      const table = tableRow2 ? { ...tableRow2, name: tableRow2.number } : null;
      return { updatedOrder, orderItems, table, changed: true };
    });

    if (changed) {
      cloudSync.recordOrderChanged(req.params.id as string, `order.${status}`);
      notifyKdsUpdate();
    }

    res.json({ order: Object.assign({}, updatedOrder, { items: orderItems, table }) });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
  }
});

router.patch('/:id/customer', orderWriteRateLimit, requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const { customer_id } = req.body;

    // Validate customer exists if providing one
    if (customer_id) {
      const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customer_id);
      if (!customer) {
        return res.status(404).json({ error: 'Customer not found' });
      }
    }

    const nowStr = now();
    const updatedOrder = withTxn(() => {
      db.prepare('UPDATE orders SET customer_id = ?, updated_at = ? WHERE id = ?')
        .run(customer_id || null, nowStr, req.params.id);

      // Keep every unpaid guest check attached to the same customer.
      db.prepare("UPDATE bills SET customer_id = ?, updated_at = ? WHERE order_id = ? AND payment_status != 'paid'")
        .run(customer_id || null, nowStr, req.params.id);

      return parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)) as any;
    });

    const customer = updatedOrder.customer_id
      ? db.prepare('SELECT * FROM customers WHERE id = ?').get(updatedOrder.customer_id)
      : null;

    cloudSync.recordOrderChanged(req.params.id as string, 'order.updated');
    notifyOrderUpdated();

    res.json({ order: { ...updatedOrder, customer } });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch('/:id/convert-to-takeaway', orderWriteRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const nowStr = now();

    withTxn(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
      if (!order) {
        throw Object.assign(new Error('Order not found'), { statusCode: 404 });
      }
      if (order.type !== 'dine_in') {
        throw Object.assign(new Error('Only dine-in orders can be converted to takeaway'), { statusCode: 400 });
      }
      if (['completed', 'cancelled'].includes(order.status)) {
        throw Object.assign(new Error('Cannot convert a completed or cancelled order'), { statusCode: 400 });
      }
      if (db.prepare('SELECT 1 FROM bills WHERE order_id = ? AND split_group_id IS NOT NULL LIMIT 1').get(req.params.id)) {
        throw Object.assign(new Error('A split dine-in check cannot be converted to takeaway'), { statusCode: 409 });
      }

      db.prepare("UPDATE orders SET type = 'takeaway', table_id = NULL, updated_at = ? WHERE id = ?")
        .run(nowStr, req.params.id);

      if (order.table_id) {
        db.prepare("UPDATE tables SET status = 'available', updated_at = ? WHERE id = ?")
          .run(nowStr, order.table_id);
      }
      return order.table_id;
    });

    const updatedOrder = parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)) as any;
    const orderItems = attachEffectiveAddons(db, db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(req.params.id).map(parseItemJson) as any[]);

    cloudSync.recordOrderChanged(req.params.id as string, 'order.type_changed');
    notifyKdsUpdate();

    res.json({ order: Object.assign({}, updatedOrder, { items: orderItems, table: null }) });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
  }
});

// ── Course Firing & Pacing ───────────────────────────────────────────────────

router.post('/:id/fire-course', orderWriteRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const orderId = req.params.id;
    const { course } = req.body || {};
    const validCourses = ['beverage', 'appetizer', 'main', 'dessert'];
    const db = getDatabase();

    const order = db.prepare('SELECT id, order_number, table_id FROM orders WHERE id = ?').get(orderId) as any;
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    let sql = "SELECT id, product_name, course, firing_status FROM order_items WHERE order_id = ? AND firing_status = 'held'";
    const params: any[] = [orderId];
    if (course) {
      if (!validCourses.includes(course)) {
        return res.status(400).json({ error: `course must be one of: ${validCourses.join(', ')}` });
      }
      sql += ' AND course = ?';
      params.push(course);
    }

    const heldItems = db.prepare(sql).all(...params) as any[];
    if (heldItems.length === 0) {
      return res.json({ ok: true, message: 'No held items found to fire', firedCount: 0, firedItems: [] });
    }

    const timestamp = now();
    const itemIds = heldItems.map((i: any) => i.id);
    const placeholders = itemIds.map(() => '?').join(',');

    db.prepare(`
      UPDATE order_items
      SET firing_status = 'fired', fired_at = ?, updated_at = ?
      WHERE id IN (${placeholders})
    `).run(timestamp, timestamp, ...itemIds);

    // Cryptographic audit chain logging for course firing event
    try {
      recordAudit(db, {
        actor_user_id: (req as any).user?.id || (req as any).user?.userId || null,
        actor_role: (req as any).user?.role || null,
        action: 'item_cancel', // Using registered audit event category for kitchen item state modifications
        entity_type: 'order_course',
        entity_id: String(orderId),
        before_json: { fired_course: course || 'all_held', held_count: heldItems.length },
        after_json: { status: 'fired', fired_at: timestamp, item_ids: itemIds },
        reason: `Course fired: ${course || 'all_held'} on order #${orderId}`,
        severity: 'info',
      });
    } catch {}

    notifyKdsUpdate();

    res.json({
      ok: true,
      orderId,
      firedCourse: course || 'all_held',
      firedCount: heldItems.length,
      firedItems: heldItems.map((i: any) => ({ ...i, firing_status: 'fired', fired_at: timestamp })),
    });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post('/:id/items/:itemId/fire', orderWriteRateLimit, requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const { id: orderId, itemId } = req.params;
    const db = getDatabase();

    const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(itemId, orderId) as any;
    if (!item) {
      return res.status(404).json({ error: 'Order item not found' });
    }

    const timestamp = now();
    db.prepare(`
      UPDATE order_items
      SET firing_status = 'fired', fired_at = ?, updated_at = ?
      WHERE id = ?
    `).run(timestamp, timestamp, itemId);

    // Cryptographic audit chain logging for single-item firing
    try {
      recordAudit(db, {
        actor_user_id: (req as any).user?.id || (req as any).user?.userId || null,
        actor_role: (req as any).user?.role || null,
        action: 'item_cancel',
        entity_type: 'order_item_course',
        entity_id: String(itemId),
        before_json: { firing_status: item.firing_status, course: item.course },
        after_json: { firing_status: 'fired', fired_at: timestamp },
        reason: `Item fired: ${item.product_name} on order #${orderId}`,
        severity: 'info',
      });
    } catch {}

    notifyKdsUpdate();

    const updated = db.prepare('SELECT * FROM order_items WHERE id = ?').get(itemId);
    res.json({ ok: true, item: updated });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch('/:id/discount', orderWriteRateLimit, requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (db.prepare('SELECT 1 FROM bills WHERE order_id = ? AND split_group_id IS NOT NULL LIMIT 1').get(req.params.id)) {
      return res.status(409).json({ error: 'Discounts cannot be changed after a check has been split' });
    }

    // Cannot apply discount to completed or cancelled orders
    if (['completed', 'cancelled'].includes(order.status)) {
      return res.status(400).json({ error: 'Cannot apply discount to a completed or cancelled order' });
    }

    const { discount_type, discount_value, discount_reason } = req.body || {};

    // Validate discount_type
    if (discount_value !== 0 && (!discount_type || !['percentage', 'amount'].includes(discount_type))) {
      return res.status(400).json({ error: 'discount_type must be "percentage" or "amount"' });
    }

    // Validate discount_value is a non-negative finite number
    if (discount_value === undefined || discount_value === null || typeof discount_value !== 'number' || discount_value < 0 || !Number.isFinite(discount_value)) {
      return res.status(400).json({ error: 'discount_value must be a non-negative number' });
    }

    // Check if approval is required
    if (discount_value > 0) {
      const requiresApproval = getSettingValue('discount_requires_approval') === 'true';
      if (requiresApproval) {
        const { override_pin } = req.body || {};
        if (!override_pin) {
          return res.status(403).json({ error: 'Manager PIN required for discounts', requiresApproval: true });
        }
        const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
        const rateLimitKey = `pin:${clientIp}:discount`;
        if (!checkPinRateLimit(rateLimitKey)) {
          return res.status(429).json({ error: 'Too many PIN attempts. Try again in 15 minutes.' });
        }
        const user = db.prepare(`SELECT * FROM users WHERE is_active = 1 AND pin_hash IS NOT NULL AND role IN (${OWNER_MANAGER_ROLE_PLACEHOLDERS})`)
          .all(...ROLE_ACCESS.ownerManager)
          .find((u: any) => verifyPin(u.pin_hash, override_pin));
        if (!user) {
          return res.status(403).json({ error: 'Invalid manager PIN' });
        }
      }
    }

    // Check discount mode
    if (discount_value > 0) {
      const discountMode = getSettingValue('discount_mode') || 'percentage';
      if (discountMode === 'flat' && discount_type === 'percentage') {
        return res.status(400).json({ error: 'Percentage discounts are disabled' });
      }
      if (discountMode === 'percentage' && discount_type === 'amount') {
        return res.status(400).json({ error: 'Flat amount discounts are disabled' });
      }
    }

    // Check against limits from settings (0 = no limit)
    if (discount_value > 0) {
      if (discount_type === 'percentage') {
        const maxPercentage = parseFloat(getSettingValue('discount_max_percentage') || '25');
        if (maxPercentage > 0 && discount_value > maxPercentage) {
          return res.status(400).json({ error: `discount_value exceeds maximum percentage of ${maxPercentage}` });
        }
      } else if (discount_type === 'amount') {
        const maxAmount = parseFloat(getSettingValue('discount_max_amount') || '0');
        if (maxAmount > 0 && discount_value > maxAmount) {
          return res.status(400).json({ error: `discount_value exceeds maximum amount of ${maxAmount}` });
        }
      }
    }
    const tenantInfo = {
      country: getSettingValue('country') || 'IN',
      business_type: getSettingValue('business_type') || 'restaurant',
      state_code: getSettingValue('state_code') || '',
      currency: getTenantCurrency(),
      taxes_enabled: getSettingValue('taxes_enabled') === 'true',
    };
    // Wrap discount, tax recalculation, and bill sync in transaction.
    const result = withTxn(() => {
      // Re-fetch and re-validate under transaction lock to prevent races with concurrent edits.
      const currentOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
      if (!currentOrder) {
        throw Object.assign(new Error('Order not found'), { statusCode: 404 });
      }
      if (['completed', 'cancelled'].includes(currentOrder.status)) {
        throw Object.assign(new Error('Cannot apply discount to a completed or cancelled order'), { statusCode: 400 });
      }

      const customer = currentOrder.customer_id
        ? db.prepare('SELECT * FROM customers WHERE id = ?').get(currentOrder.customer_id) as any
        : null;
      const currency = getTenantCurrency();
      const decimals = getCurrencyFractionDigits(currency);
      const minorFactor = getCurrencyMinorUnitFactor(currency);

      // Calculate discount amount
      let discountAmount = 0;
      if (discount_value > 0) {
        if (discount_type === 'percentage') {
          discountAmount = new Decimal(currentOrder.subtotal)
            .times(discount_value)
            .dividedBy(100)
            .toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
            .toNumber();
        } else {
          discountAmount = Math.min(discount_value, currentOrder.subtotal);
        }
        discountAmount = new Decimal(discountAmount).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      }

      // Recalculate tax from item-level data to avoid compounding on repeated discount edits.
      const activeItems = db.prepare("SELECT * FROM order_items WHERE order_id = ? AND status != 'cancelled'").all(req.params.id) as any[];
      let freshTax = 0;
      let exclusiveTax = 0;
      const allTaxBreakdowns: any[] = [];
      const allTaxSnapshots: (string | null)[] = [];
      for (const item of activeItems) {
        freshTax += item.tax_amount || 0;
        if (item.tax_type !== 'inclusive') {
          exclusiveTax += item.tax_amount || 0;
        }
        if (item.tax_breakdown) {
          try {
            const breakdown = JSON.parse(item.tax_breakdown);
            if (Array.isArray(breakdown)) allTaxBreakdowns.push(breakdown);
          } catch { }
        }
        allTaxSnapshots.push(item.tax_snapshot || null);
      }
      let newTaxAmount = freshTax;
      let newExclusiveTax = exclusiveTax;
      let taxRatio = 1;
      if (discountAmount > 0 && currentOrder.subtotal > 0) {
        const discountedSubtotal = Math.max(0, new Decimal(currentOrder.subtotal).minus(discountAmount).toNumber());
        taxRatio = new Decimal(discountedSubtotal).dividedBy(currentOrder.subtotal).toNumber();
        newTaxAmount = new Decimal(freshTax).times(taxRatio).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
        newExclusiveTax = new Decimal(exclusiveTax).times(taxRatio).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      }

      const discountedSubtotal = Math.max(0, new Decimal(currentOrder.subtotal).minus(discountAmount).toNumber());
      const chargeTaxes = calculateConfiguredChargeTaxes(tenantInfo, currentOrder, customer);
      const taxRollup = combineItemAndChargeTaxes({
        itemTaxAmount: newTaxAmount,
        itemExclusiveTaxAmount: newExclusiveTax,
        itemBreakdowns: allTaxBreakdowns,
        itemSnapshots: allTaxSnapshots,
        itemTaxRatio: taxRatio,
        chargeTaxes,
        minorFactor,
      });
      const preRoundTotal = new Decimal(discountedSubtotal)
        .plus(taxRollup.exclusiveTaxAmount)
        .plus(currentOrder.packaging_charge || 0)
        .plus(currentOrder.delivery_charge || 0)
        .plus(currentOrder.service_charge || 0);
      const newTotal = preRoundTotal.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      const roundOff = 0;

      db.prepare(`
        UPDATE orders SET discount_amount = ?, discount_type = ?, discount_value = ?,
          discount_reason = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, total = ?, round_off = ?, updated_at = ? WHERE id = ?
      `).run(
        discountAmount,
        discount_value > 0 ? discount_type : null,
        discount_value > 0 ? discount_value : null,
        discount_value > 0 ? (discount_reason || null) : null,
        taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, newTotal, roundOff, now(), req.params.id
      );

      // Sync discount to bill if it exists and is unpaid
      const existingBill = db.prepare('SELECT * FROM bills WHERE order_id = ? AND payment_status != ?')
        .get(req.params.id, 'paid') as any;
      if (existingBill) {
        const pack = getActiveCountryPack(tenantInfo.country);
        const { total: billTotal, adjustment: billRoundOff } = applyPayableRounding(newTotal, pack, currency);
        const newBillBalance = Math.max(0, billTotal - (existingBill.paid_amount || 0));
        db.prepare(`
          UPDATE bills SET discount_amount = ?, discount_type = ?, discount_value = ?,
            discount_reason = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, total = ?, balance = ?, service_charge = ?, round_off = ?, updated_at = ?
          WHERE id = ?
        `).run(
          discountAmount,
          discount_value > 0 ? discount_type : null,
          discount_value > 0 ? discount_value : null,
          discount_value > 0 ? (discount_reason || null) : null,
          taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, billTotal, newBillBalance, currentOrder.service_charge || 0, billRoundOff, now(), existingBill.id
        );
      }

      const updatedOrder = parseRowJson(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)) as any;

      recordAudit({
        action: 'discount_apply',
        entity_type: 'order',
        entity_id: String(req.params.id),
        before_json: JSON.stringify({ discount_amount: currentOrder.discount_amount, total: currentOrder.total }),
        after_json: JSON.stringify({ discount_amount: discountAmount, discount_type, discount_value, total: newTotal }),
        reason: discount_reason || null,
        actor_user_id: (req as any).user?.id || (req as any).user?.userId || null,
        actor_role: (req as any).user?.role || null,
        ip: req.ip || req.socket.remoteAddress || null,
        severity: discountAmount > 0 ? 'info' : 'info',
      }, db);

      return updatedOrder;
    });

    notifyOrderUpdated();
    res.json({ order: result });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
  }
});

router.patch('/:id/items/:itemId/discount', orderWriteRateLimit, requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (db.prepare('SELECT 1 FROM bills WHERE order_id = ? AND split_group_id IS NOT NULL LIMIT 1').get(req.params.id)) {
      return res.status(409).json({ error: 'Discounts cannot be changed after a check has been split' });
    }

    // Cannot apply discount to completed or cancelled orders
    if (['completed', 'cancelled'].includes(order.status)) {
      return res.status(400).json({ error: 'Cannot apply discount to a completed or cancelled order' });
    }

    const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(req.params.itemId, req.params.id) as any;
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    if (['cancelled', 'voided', 'void_adjustment', 'refunded'].includes(item.status)) {
      return res.status(400).json({ error: 'Cannot apply discount to a cancelled, voided, or refunded item' });
    }

    const { discount_type, discount_value } = req.body;

    // Validate discount_type
    if (!discount_type || !['percentage', 'amount'].includes(discount_type)) {
      return res.status(400).json({ error: 'discount_type must be "percentage" or "amount"' });
    }

    // Validate discount_value is a positive number
    if (discount_value === undefined || discount_value === null || typeof discount_value !== 'number' || discount_value <= 0) {
      return res.status(400).json({ error: 'discount_value must be a positive number' });
    }

    // Check if approval is required
    const requiresApproval = getSettingValue('discount_requires_approval') === 'true';
    if (requiresApproval) {
      const { override_pin } = req.body;
      if (!override_pin) {
        return res.status(403).json({ error: 'Manager PIN required for discounts', requiresApproval: true });
      }
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const rateLimitKey = `pin:${clientIp}:item-discount`;
      if (!checkPinRateLimit(rateLimitKey)) {
        return res.status(429).json({ error: 'Too many PIN attempts. Try again in 15 minutes.' });
      }
      const user = db.prepare(`SELECT * FROM users WHERE is_active = 1 AND pin_hash IS NOT NULL AND role IN (${OWNER_MANAGER_ROLE_PLACEHOLDERS})`)
        .all(...ROLE_ACCESS.ownerManager)
        .find((u: any) => verifyPin(u.pin_hash, override_pin));
      if (!user) {
        return res.status(403).json({ error: 'Invalid manager PIN' });
      }
    }

    // Check discount mode
    const discountMode = getSettingValue('discount_mode') || 'percentage';
    if (discountMode === 'flat' && discount_type === 'percentage') {
      return res.status(400).json({ error: 'Percentage discounts are disabled' });
    }
    if (discountMode === 'percentage' && discount_type === 'amount') {
      return res.status(400).json({ error: 'Flat amount discounts are disabled' });
    }

    // BUG #14 FIX: Check item-level discount against max settings (0 = no limit)
    if (discount_type === 'percentage') {
      const maxPercentage = parseFloat(getSettingValue('discount_max_percentage') || '25');
      if (maxPercentage > 0 && discount_value > maxPercentage) {
        return res.status(400).json({ error: `discount_value exceeds maximum percentage of ${maxPercentage}` });
      }
    } else if (discount_type === 'amount') {
      const maxAmount = parseFloat(getSettingValue('discount_max_amount') || '0');
      if (maxAmount > 0 && discount_value > maxAmount) {
        return res.status(400).json({ error: `discount_value exceeds maximum amount of ${maxAmount}` });
      }
    }

    // Calculate item discount amount (include addon prices)
    const addonRows = db.prepare('SELECT price, quantity FROM order_item_addons WHERE order_item_id = ?').all(item.id) as { price: number; quantity?: number }[];
    const addonTotal = addonRows.reduce((sum, addon) => sum + (addon.price || 0) * (addon.quantity || 1) * item.quantity, 0);
    const itemBaseTotal = item.unit_price * item.quantity + addonTotal;
    const currency = getTenantCurrency();
    const decimals = getCurrencyFractionDigits(currency);
    const minorFactor = getCurrencyMinorUnitFactor(currency);

    let discountAmount: number;
    if (discount_type === 'percentage') {
      discountAmount = (itemBaseTotal * discount_value) / 100;
    } else {
      discountAmount = Math.min(discount_value, itemBaseTotal);
    }
    discountAmount = Number(discountAmount.toFixed(decimals));

    // Recalculate item subtotal after discount
    const newSubtotal = Math.max(0, itemBaseTotal - discountAmount);

    // Recalculate tax on discounted subtotal
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.product_id) as any;
    const customer = order.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(order.customer_id) as any : null;
    const settings = db.prepare("SELECT * FROM settings WHERE key IN ('country', 'business_type', 'state_code', 'taxes_enabled')").all() as any[];
    const settingsMap = Object.fromEntries(settings.map((s: any) => [s.key, s.value]));
    const tenantInfo = {
      country: settingsMap.country || 'IN',
      business_type: settingsMap.business_type || 'restaurant',
      state_code: settingsMap.state_code || '',
      currency: getTenantCurrency(),
      taxes_enabled: settingsMap.taxes_enabled === 'true',
    };
    const taxResult = calculateItemTax(tenantInfo, product, newSubtotal, customer);
    const newTaxAmount = taxResult.tax_amount;
    const newTaxBreakdown = taxResult.tax_breakdown;
    const newTaxSnapshotJson = taxResult.tax_snapshot ? JSON.stringify(taxResult.tax_snapshot) : null;

    const newTotal = newSubtotal + (taxResult.tax_type === 'inclusive' ? 0 : newTaxAmount);

    const updatedItem = withTxn(() => {
      // Update item with recalculated tax
      db.prepare(`
        UPDATE order_items SET discount_amount = ?,
          subtotal = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, tax_type = ?,
          total = ?, updated_at = ? WHERE id = ?
      `).run(
        discountAmount, newSubtotal, newTaxAmount, JSON.stringify(newTaxBreakdown),
        newTaxSnapshotJson, taxResult.tax_type, newTotal, now(), req.params.itemId,
      );

      // Update order totals excluding cancelled, voided, or refunded items.
      const allItems = db.prepare("SELECT * FROM order_items WHERE order_id = ? AND status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')").all(req.params.id) as any[];
      let orderSubtotal = 0;
      let orderTax = 0;
      let exclusiveOrderTax = 0;
      const allTaxBreakdowns: any[] = [];
      const allTaxSnapshots: (string | null)[] = [];
      for (const i of allItems) {
        orderSubtotal += i.subtotal;
        orderTax += i.tax_amount;
        if (i.tax_type !== 'inclusive') {
          exclusiveOrderTax += i.tax_amount;
        }
        if (i.tax_breakdown) {
          try {
            const breakdown = JSON.parse(i.tax_breakdown);
            if (Array.isArray(breakdown)) allTaxBreakdowns.push(breakdown);
          } catch { }
        }
        allTaxSnapshots.push(i.tax_snapshot || null);
      }

      // Recalculate order-level discount proportionally on new subtotal
      const existingDiscountAmount = order.discount_amount || 0;
      let newOrderDiscount = existingDiscountAmount;
      if (existingDiscountAmount > 0 && order.subtotal > 0) {
        // Scale discount proportionally to new subtotal
        newOrderDiscount = new Decimal(existingDiscountAmount)
          .times(orderSubtotal)
          .dividedBy(order.subtotal)
          .toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
          .toNumber();
      }

      // Recalculate tax on discounted subtotal
      const discountedSubtotal = Math.max(0, new Decimal(orderSubtotal).minus(newOrderDiscount).toNumber());
      let newOrderTax = orderTax;
      let newExclusiveOrderTax = exclusiveOrderTax;
      let taxRatio = 1;
      if (newOrderDiscount > 0 && orderSubtotal > 0) {
        taxRatio = new Decimal(discountedSubtotal).dividedBy(orderSubtotal).toNumber();
        newOrderTax = new Decimal(orderTax).times(taxRatio).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
        newExclusiveOrderTax = new Decimal(exclusiveOrderTax).times(taxRatio).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      }

      const chargeTaxes = calculateConfiguredChargeTaxes(tenantInfo, order, customer);
      const taxRollup = combineItemAndChargeTaxes({
        itemTaxAmount: newOrderTax,
        itemExclusiveTaxAmount: newExclusiveOrderTax,
        itemBreakdowns: allTaxBreakdowns,
        itemSnapshots: allTaxSnapshots,
        itemTaxRatio: taxRatio,
        chargeTaxes,
        minorFactor,
      });
      const preRoundTotal = new Decimal(discountedSubtotal)
        .plus(taxRollup.exclusiveTaxAmount)
        .plus(order.packaging_charge || 0)
        .plus(order.delivery_charge || 0)
        .plus(order.service_charge || 0);
      const orderTotal = preRoundTotal.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
      const roundOff = 0;

      db.prepare(`
        UPDATE orders SET subtotal = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, discount_amount = ?, total = ?, round_off = ?, updated_at = ? WHERE id = ?
      `).run(orderSubtotal, taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, newOrderDiscount, orderTotal, roundOff, now(), req.params.id);

      // BUG #15 FIX: Sync item-level discount to bill
      const existingBill = db.prepare("SELECT * FROM bills WHERE order_id = ? AND payment_status != 'paid'").get(req.params.id) as any;
      if (existingBill) {
        const pack = getActiveCountryPack(tenantInfo.country);
        const { total: billTotal, adjustment: billRoundOff } = applyPayableRounding(orderTotal, pack, currency);
        const newBillBalance = Math.max(0, billTotal - (existingBill.paid_amount || 0));
        db.prepare(`UPDATE bills SET total = ?, balance = ?, tax_amount = ?, tax_breakdown = ?, tax_snapshot = ?, discount_amount = ?, service_charge = ?, round_off = ?, updated_at = ? WHERE id = ?`)
          .run(billTotal, newBillBalance, taxRollup.taxAmount, JSON.stringify(taxRollup.breakdowns), taxRollup.snapshotJson, newOrderDiscount, order.service_charge || 0, billRoundOff, now(), existingBill.id);
      }

      const updated = db.prepare('SELECT * FROM order_items WHERE id = ?').get(req.params.itemId) as any;

      recordAudit({
        action: 'discount_apply',
        entity_type: 'order_item',
        entity_id: String(req.params.itemId),
        before_json: JSON.stringify({ item_id: item.id, discount_amount: item.discount_amount, total: item.total }),
        after_json: JSON.stringify({ item_id: item.id, discount_amount: discountAmount, discount_type, discount_value, total: newTotal }),
        reason: req.body?.discount_reason || null,
        actor_user_id: (req as any).user?.id || (req as any).user?.userId || null,
        actor_role: (req as any).user?.role || null,
        ip: req.ip || req.socket.remoteAddress || null,
        severity: 'info',
      }, db);

      return updated;
    });

    res.json({ item: updatedItem });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
  }
});

// Toggle rush/priority status on an active order
router.patch('/:id/rush', requireRole(...ROLE_ACCESS.sales), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const isRush = req.body?.is_rush ? 1 : 0;
    db.prepare('UPDATE orders SET is_rush = ?, updated_at = ? WHERE id = ?').run(isRush, now(), req.params.id);
    notifyKdsUpdate();
    notifyOrderUpdated();
    res.json({ ok: true, id: order.id, is_rush: Boolean(isRush) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// Comp (100% complimentary) a specific order item with reason + Manager PIN
router.post('/:id/items/:itemId/comp', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const compReason = typeof req.body?.comp_reason === 'string' ? req.body.comp_reason.trim() : '';
    if (!compReason) {
      return res.status(400).json({ error: 'comp_reason is required' });
    }
    const overridePin = typeof req.body?.override_pin === 'string' ? req.body.override_pin.trim() : '';
    const callerRole = (req as any).user?.role;
    const isManagerOrOwner = callerRole === 'owner' || callerRole === 'manager';
    if (!isManagerOrOwner && !overridePin) {
      return res.status(403).json({ error: 'Manager PIN is required to comp an item' });
    }
    if (overridePin) {
      const managers = db.prepare(`SELECT id, pin_hash FROM users WHERE role IN (${OWNER_MANAGER_ROLE_PLACEHOLDERS}) AND is_active = 1 AND pin_hash IS NOT NULL`).all(...ROLE_ACCESS.ownerManager) as any[];
      const matched = managers.some((m) => verifyPin(overridePin, m.pin_hash));
      if (!matched) {
        return res.status(403).json({ error: 'Invalid manager PIN' });
      }
    }

    const updatedItem = withTxn(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as any;
      if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });
      const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(req.params.itemId, req.params.id) as any;
      if (!item) throw Object.assign(new Error('Order item not found'), { statusCode: 404 });
      if (['cancelled', 'voided', 'void_adjustment', 'refunded'].includes(item.status)) {
        throw Object.assign(new Error('Cannot comp a cancelled, voided, or refunded item'), { statusCode: 400 });
      }

      const compDiscount = Number(item.subtotal || 0);
      db.prepare(`
        UPDATE order_items
        SET discount_amount = ?, tax_amount = 0, total = 0, is_comp = 1, comp_reason = ?, updated_at = ?
        WHERE id = ?
      `).run(compDiscount, compReason, now(), item.id);

      const activeItems = db.prepare("SELECT * FROM order_items WHERE order_id = ? AND status NOT IN ('cancelled','voided','void_adjustment','refunded')").all(req.params.id) as any[];
      const newSubtotal = activeItems.reduce((s, r) => s + Number(r.subtotal || 0), 0);
      const newTax = activeItems.reduce((s, r) => s + Number(r.tax_amount || 0), 0);
      const newItemDiscounts = activeItems.reduce((s, r) => s + Number(r.discount_amount || 0), 0);
      const newTotal = Math.max(0, newSubtotal + newTax - newItemDiscounts + Number(order.packaging_charge || 0) + Number(order.delivery_charge || 0) + Number(order.service_charge || 0));

      db.prepare('UPDATE orders SET tax_amount = ?, discount_amount = ?, total = ?, updated_at = ? WHERE id = ?')
        .run(newTax, newItemDiscounts, newTotal, now(), req.params.id);

      const existingBill = db.prepare("SELECT * FROM bills WHERE order_id = ? AND payment_status != 'paid'").get(req.params.id) as any;
      if (existingBill) {
        const newBalance = Math.max(0, newTotal - Number(existingBill.paid_amount || 0));
        db.prepare('UPDATE bills SET total = ?, balance = ?, tax_amount = ?, discount_amount = ?, updated_at = ? WHERE id = ?')
          .run(newTotal, newBalance, newTax, newItemDiscounts, now(), existingBill.id);
      }

      recordAudit({
        action: 'item_comp',
        entity_type: 'order_item',
        entity_id: String(item.id),
        before_json: JSON.stringify({ total: item.total, discount_amount: item.discount_amount }),
        after_json: JSON.stringify({ total: 0, is_comp: 1, comp_reason: compReason }),
        reason: compReason,
        actor_user_id: (req as any).user?.userId || null,
        actor_role: callerRole || null,
        ip: req.ip || null,
        severity: 'warning',
      }, db);

      return db.prepare('SELECT * FROM order_items WHERE id = ?').get(item.id);
    });

    notifyOrderUpdated();
    res.json({ ok: true, item: updatedItem });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Internal server error' });
  }
});

export const orderRoutes = router;
