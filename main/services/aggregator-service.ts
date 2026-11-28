import { getDatabase, generateOrderNumber, now } from '../db';
import { deductIngredientsForOrderItems, restoreIngredientsForOrderItems } from './inventory-engine';
import { notifyKdsUpdate } from './kds';
import { getAggregatorAdapter, AggregatorActionResult } from './aggregator-adapter';
import { initAggregatorSimulators } from './aggregator-simulator';
import crypto from 'crypto';

// Initialize default mock simulators for testing & offline usage
initAggregatorSimulators();

export interface NormalizedOrderItem {
  product_id?: string;
  sku?: string;
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  special_instructions?: string;
  addons?: Array<{ id?: string; name: string; price: number }>;
}

export interface NormalizedAggregatorOrder {
  platform: 'swiggy' | 'zomato' | 'direct';
  external_order_id: string;
  customer_name?: string;
  customer_phone?: string;
  delivery_address?: string;
  rider_name?: string;
  rider_phone?: string;
  rider_status?: 'unassigned' | 'assigned' | 'arrived' | 'picked_up';
  packaging_charge?: number;
  delivery_charge?: number;
  service_charge?: number;
  subtotal: number;
  tax_amount: number;
  total: number;
  special_instructions?: string;
  prep_time_minutes?: number;
  items: NormalizedOrderItem[];
  raw_payload?: any;
}

/**
 * Normalizes Swiggy Partner webhook payload into standard aggregator structure.
 */
export function normalizeSwiggyOrder(payload: any): NormalizedAggregatorOrder {
  const externalId = String(payload.order_id || payload.orderId || payload.id || `SW-${Date.now()}`);
  const customer = payload.customer || {};
  const bill = payload.bill_details || payload.billDetails || payload.pricing || payload.bill || {};
  const rawItems = Array.isArray(payload.items)
    ? payload.items
    : (Array.isArray(payload.order_items)
      ? payload.order_items
      : (Array.isArray(payload.cart?.items) ? payload.cart.items : []));

  const items: NormalizedOrderItem[] = rawItems.map((it: any) => {
    const qty = Number(it.quantity) || 1;
    const price = Number(it.price || it.unit_price || it.base_price || 0);
    const addons = Array.isArray(it.addons) ? it.addons.map((a: any) => ({
      id: a.id ? String(a.id) : undefined,
      name: String(a.name || a.addon_name || 'Addon'),
      price: Number(a.price || 0),
    })) : [];

    return {
      product_id: it.item_id ? String(it.item_id) : (it.product_id ? String(it.product_id) : undefined),
      sku: it.sku ? String(it.sku) : undefined,
      name: String(it.name || it.item_name || 'Item'),
      quantity: qty,
      unit_price: price,
      total: Number(it.total || (price * qty)),
      special_instructions: it.special_instructions || it.instructions || undefined,
      addons,
    };
  });

  const subtotal = Number(bill.item_total || bill.subtotal || items.reduce((s, i) => s + i.total, 0));
  const packaging = Number(bill.packaging_charge || bill.packing_charges || payload.packaging_charge || 0);
  const delivery = Number(bill.delivery_charge || payload.delivery_charge || 0);
  const taxes = Number(bill.taxes || bill.tax_amount || payload.tax || 0);
  const total = Number(bill.total || bill.net_amount || (subtotal + packaging + taxes));

  const rider = payload.rider || payload.delivery_partner || {};

  return {
    platform: 'swiggy',
    external_order_id: externalId,
    customer_name: customer.name || 'Swiggy Customer',
    customer_phone: customer.phone || customer.mobile || null,
    delivery_address: payload.delivery_address || payload.drop_address || null,
    rider_name: rider.name || null,
    rider_phone: rider.phone || null,
    rider_status: rider.status || (rider.name ? 'assigned' : 'unassigned'),
    packaging_charge: packaging,
    delivery_charge: delivery,
    service_charge: 0,
    subtotal,
    tax_amount: taxes,
    total,
    special_instructions: payload.special_instructions || payload.delivery_notes || undefined,
    prep_time_minutes: Number(payload.prep_time || payload.prep_time_minutes || 20),
    items,
    raw_payload: payload,
  };
}

/**
 * Normalizes Zomato Partner webhook payload into standard aggregator structure.
 */
export function normalizeZomatoOrder(payload: any): NormalizedAggregatorOrder {
  const externalId = String(payload.order_id || payload.orderId || payload.id || `ZM-${Date.now()}`);
  const customer = payload.customer_details || payload.customer || {};
  const delivery = payload.delivery_details || payload.delivery || {};
  const bill = payload.payment || payload.bill_details || {};
  const rawItems = Array.isArray(payload.order_items) ? payload.order_items : (Array.isArray(payload.items) ? payload.items : []);

  const items: NormalizedOrderItem[] = rawItems.map((it: any) => {
    const qty = Number(it.quantity) || 1;
    const price = Number(it.price || it.unit_price || 0);
    const addons = Array.isArray(it.addons) ? it.addons.map((a: any) => ({
      id: a.id ? String(a.id) : undefined,
      name: String(a.name || 'Addon'),
      price: Number(a.price || 0),
    })) : [];

    return {
      product_id: it.id ? String(it.id) : (it.product_id ? String(it.product_id) : undefined),
      sku: it.sku ? String(it.sku) : undefined,
      name: String(it.name || 'Item'),
      quantity: qty,
      unit_price: price,
      total: Number(it.total || (price * qty)),
      special_instructions: it.instructions || undefined,
      addons,
    };
  });

  const subtotal = Number(bill.subtotal || bill.item_total || items.reduce((s, i) => s + i.total, 0));
  const packaging = Number(bill.packaging_charge || bill.packing_charge || 0);
  const deliveryCharge = Number(bill.delivery_charge || 0);
  const taxes = Number(bill.taxes || bill.tax_amount || 0);
  const total = Number(bill.total || bill.grand_total || (subtotal + packaging + taxes));

  const rider = payload.rider_details || payload.delivery_partner || {};

  return {
    platform: 'zomato',
    external_order_id: externalId,
    customer_name: customer.name || 'Zomato Customer',
    customer_phone: customer.phone || customer.contact || null,
    delivery_address: delivery.delivery_address || delivery.address || null,
    rider_name: rider.name || null,
    rider_phone: rider.phone || null,
    rider_status: rider.status || (rider.name ? 'assigned' : 'unassigned'),
    packaging_charge: packaging,
    delivery_charge: deliveryCharge,
    service_charge: 0,
    subtotal,
    tax_amount: taxes,
    total,
    special_instructions: payload.instructions || payload.cooking_instructions || undefined,
    prep_time_minutes: Number(payload.prep_time || payload.preparation_time || 20),
    items,
    raw_payload: payload,
  };
}

/**
 * Validates HMAC-SHA256 signature for webhooks.
 */
export function verifyWebhookSignature(payloadString: string, signature: string | undefined, secret: string | undefined): boolean {
  if (!secret) return false;
  if (!signature) return false;

  try {
    const expected = crypto.createHmac('sha256', secret).update(payloadString).digest('hex');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

/**
 * Ingests a normalized aggregator delivery order into the local SQLite POS database,
 * triggers recipe raw inventory deduction, and alerts kitchen KDS over WebSocket.
 */
export function ingestAggregatorOrder(order: NormalizedAggregatorOrder): {
  ok: boolean;
  order_id: number;
  order_number: string;
  status: string;
  duplicate?: boolean;
} {
  const db = getDatabase();

  // 1. Check for Duplicate Ingestion (Idempotency)
  const existing = db.prepare(`
    SELECT id, order_number, status
    FROM orders
    WHERE online_platform = ? AND external_order_id = ?
  `).get(order.platform, order.external_order_id) as any;

  if (existing) {
    return {
      ok: true,
      order_id: existing.id,
      order_number: existing.order_number,
      status: existing.status,
      duplicate: true,
    };
  }

  // 2. Query Aggregator Config for Auto-Accept
  const config = db.prepare('SELECT auto_accept, default_prep_time_minutes FROM aggregator_configs WHERE platform = ?')
    .get(order.platform) as any;
  const autoAccept = config ? config.auto_accept === 1 : true;
  const initialStatus = autoAccept ? 'preparing' : 'pending';
  let finalStatus = initialStatus;
  const prepTime = order.prep_time_minutes || (config ? config.default_prep_time_minutes : 20);

  const orderNumber = generateOrderNumber();
  const timestamp = now();

  let createdOrderId = 0;
  const inventoryItemsToDeduct: Array<{ product_id: string; quantity: number }> = [];
  const trackedProductItems: Array<{ orderItemId: number; productId: string; quantity: number }> = [];
  let hasUnmappedProduct = false;

  db.transaction(() => {
    // 3. Insert Master Order Record
    const insertOrderStmt = db.prepare(`
      INSERT INTO orders (
        order_number, type, online_platform, external_order_id,
        customer_name, customer_phone, delivery_address,
        rider_name, rider_phone, rider_status, prep_time_minutes,
        special_instructions, packaging_charge, delivery_charge, service_charge,
        subtotal, tax_amount, total, status, aggregator_raw_payload,
        cooking_started_at, created_at, updated_at
      )
      VALUES (?, 'delivery', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = insertOrderStmt.run(
      orderNumber,
      order.platform,
      order.external_order_id,
      order.customer_name || null,
      order.customer_phone || null,
      order.delivery_address || null,
      order.rider_name || null,
      order.rider_phone || null,
      order.rider_status || 'unassigned',
      prepTime,
      order.special_instructions || null,
      order.packaging_charge || 0,
      order.delivery_charge || 0,
      order.service_charge || 0,
      order.subtotal,
      order.tax_amount,
      order.total,
      initialStatus,
      order.raw_payload ? JSON.stringify(order.raw_payload) : null,
      initialStatus === 'preparing' ? timestamp : null,
      timestamp,
      timestamp
    );

    createdOrderId = Number(result.lastInsertRowid);

    // 4. Insert Order Items (resolving to local products if possible)
    const findMappedStmt = db.prepare(`
      SELECT p.id, p.name, p.price, p.sku, p.track_inventory
      FROM aggregator_item_mappings m
      JOIN products p ON m.product_id = p.id
      WHERE m.platform = ? AND m.external_item_id = ? AND p.is_active = 1
      LIMIT 1
    `);

    const findProductStmt = db.prepare(`
      SELECT id, name, price, sku, track_inventory
      FROM products
      WHERE (id = ? OR sku = ? OR LOWER(name) = LOWER(?)) AND is_active = 1
      LIMIT 1
    `);

    const insertItemStmt = db.prepare(`
      INSERT INTO order_items (
        order_id, product_id, product_name, product_sku, unit_price,
        quantity, inventory_deducted_quantity, subtotal, tax_amount, tax_breakdown, total,
        special_instructions, status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, '{}', ?, ?, ?, ?, ?)
    `);

    const insertAddonStmt = db.prepare(`
      INSERT INTO order_item_addons (order_item_id, addon_id, addon_name, price)
      VALUES (?, ?, ?, ?)
    `);

    for (const item of order.items) {
      const match = (item.product_id ? findMappedStmt.get(order.platform.toLowerCase(), String(item.product_id)) : undefined) as any
        || findProductStmt.get(
          item.product_id || '',
          item.sku || '',
          item.name.trim()
        ) as any;

      const productId = match ? match.id : (item.product_id || `agg-${crypto.randomBytes(4).toString('hex')}`);
      const productName = match ? match.name : item.name;
      const sku = match ? match.sku : (item.sku || null);
      if (!match) hasUnmappedProduct = true;
      const unitPrice = item.unit_price;
      const quantity = item.quantity;
      const itemSubtotal = item.total || (unitPrice * quantity);

      const itemRes = insertItemStmt.run(
        createdOrderId,
        productId,
        productName,
        sku,
        unitPrice,
        quantity,
        itemSubtotal,
        itemSubtotal,
        item.special_instructions || null,
        initialStatus,
        timestamp,
        timestamp
      );

      const orderItemId = Number(itemRes.lastInsertRowid);

      if (Array.isArray(item.addons)) {
        for (const addon of item.addons) {
          insertAddonStmt.run(
            orderItemId,
            addon.id || `addon-${crypto.randomBytes(4).toString('hex')}`,
            addon.name,
            addon.price
          );
        }
      }

      if (match) {
        inventoryItemsToDeduct.push({ product_id: match.id, quantity });
        if (match.track_inventory === 1) {
          trackedProductItems.push({ orderItemId, productId: match.id, quantity });
        }
      }
    }

    // An automatically accepted order and its inventory movement must commit
    // together. If stock is short, retain the provider order for staff review
    // instead of acknowledging it as preparing without a matching deduction.
    if (initialStatus === 'preparing' && hasUnmappedProduct) {
      finalStatus = 'pending';
      db.prepare("UPDATE orders SET status = 'pending', cooking_started_at = NULL WHERE id = ?").run(createdOrderId);
      db.prepare("UPDATE order_items SET status = 'pending' WHERE order_id = ?").run(createdOrderId);
    } else if (initialStatus === 'preparing' && inventoryItemsToDeduct.length > 0) {
      const productDemand = new Map<string, number>();
      for (const item of trackedProductItems) {
        productDemand.set(item.productId, (productDemand.get(item.productId) || 0) + item.quantity);
      }
      const productStockShort = [...productDemand.entries()].some(([productId, quantity]) => {
        const product = db.prepare('SELECT stock_quantity FROM products WHERE id = ? AND track_inventory = 1').get(productId) as { stock_quantity: number } | undefined;
        return !product || Number(product.stock_quantity) < quantity;
      });
      const inventory = productStockShort ? null : deductIngredientsForOrderItems(
        inventoryItemsToDeduct,
        `${order.platform.toUpperCase()} #${order.external_order_id}`,
        false,
      );
      if (productStockShort || !inventory?.success) {
        finalStatus = 'pending';
        db.prepare("UPDATE orders SET status = 'pending', cooking_started_at = NULL WHERE id = ?").run(createdOrderId);
        db.prepare("UPDATE order_items SET status = 'pending' WHERE order_id = ?").run(createdOrderId);
      } else {
        const updateProductStock = db.prepare(`
          UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = ?
          WHERE id = ? AND track_inventory = 1 AND stock_quantity >= ?
        `);
        const markProductDeduction = db.prepare('UPDATE order_items SET inventory_deducted_quantity = ? WHERE id = ?');
        for (const item of trackedProductItems) {
          const deducted = updateProductStock.run(item.quantity, timestamp, item.productId, item.quantity);
          if (deducted.changes !== 1) throw new Error('Tracked product stock changed during aggregator acceptance');
          markProductDeduction.run(item.quantity, item.orderItemId);
        }
      }
    }
  })();

  // 6. Notify Kitchen Display System (KDS) immediately
  notifyKdsUpdate();

  // 7. Auto-accept outbound sync to aggregator partner if order was accepted
  if (finalStatus === 'preparing' && order.external_order_id) {
    sendAggregatorOutboundAction(order.platform, order.external_order_id, 'accept', { prep_time_minutes: prepTime })
      .catch((err) => console.warn(`[Aggregator] Auto-accept dispatch failed: ${err.message}`));
  }

  return {
    ok: true,
    order_id: createdOrderId,
    order_number: orderNumber,
    status: finalStatus,
  };
}

/**
 * Updates delivery rider details and arrival status.
 */
export function updateRiderStatus(
  platform: string,
  externalOrderId: string,
  riderStatus: 'unassigned' | 'assigned' | 'arrived' | 'picked_up',
  riderInfo?: { name?: string; phone?: string }
): boolean {
  const db = getDatabase();
  const timestamp = now();

  const res = db.prepare(`
    UPDATE orders
    SET rider_status = ?,
        rider_name = COALESCE(?, rider_name),
        rider_phone = COALESCE(?, rider_phone),
        updated_at = ?
    WHERE online_platform = ? AND external_order_id = ?
  `).run(
    riderStatus,
    riderInfo?.name || null,
    riderInfo?.phone || null,
    timestamp,
    platform,
    externalOrderId
  );

  if (res.changes > 0) {
    notifyKdsUpdate();
    return true;
  }
  return false;
}

/**
 * Cancels an aggregator order and restores deducted raw ingredients.
 */
export function cancelAggregatorOrder(
  platform: string,
  externalOrderId: string,
  cancellationReason?: string
): boolean {
  const db = getDatabase();
  const timestamp = now();

  const changed = db.transaction(() => {
    const order = db.prepare(`
      SELECT id, order_number, status
      FROM orders
      WHERE online_platform = ? AND external_order_id = ?
    `).get(platform, externalOrderId) as any;
    if (!order || order.status === 'cancelled') return false;

    const items = db.prepare(`
      SELECT id, product_id, quantity, inventory_deducted_quantity
      FROM order_items
      WHERE order_id = ?
    `).all(order.id) as any[];

    for (const item of items) {
      if (item.inventory_deducted_quantity > 0) {
        db.prepare('UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?')
          .run(item.inventory_deducted_quantity, timestamp, item.product_id);
      }
    }

    restoreIngredientsForOrderItems(items, `${platform.toUpperCase()} #${externalOrderId}`, 'Aggregator Order Cancellation');

    db.prepare(`
      UPDATE orders
      SET status = 'cancelled',
          cancellation_reason = ?,
          cancelled_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(cancellationReason || `${platform.toUpperCase()} cancelled`, timestamp, timestamp, order.id);

    db.prepare(`
      UPDATE order_items
      SET status = 'cancelled',
          updated_at = ?
      WHERE order_id = ?
    `).run(timestamp, order.id);
    return true;
  })();

  if (!changed) return false;

  notifyKdsUpdate();
  return true;
}

// ── Outbound Aggregator Outbox & Status Sync (D7) ──────────────────────────

/**
 * Enqueues an outbound aggregator action to the persistent outbox table.
 */
export function enqueueAggregatorOutbox(
  platform: string,
  externalOrderId: string,
  action: 'accept' | 'ready' | 'reject' | 'dispatch',
  payload: any = {},
): string {
  const db = getDatabase();
  const id = `aout_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const payloadJson = JSON.stringify(payload || {});
  const timestamp = now();

  db.prepare(`
    INSERT INTO aggregator_outbox (id, platform, external_order_id, action, payload_json, status, attempts, last_error, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 0, NULL, ?, ?)
  `).run(id, platform.toLowerCase(), externalOrderId, action, payloadJson, timestamp, timestamp);

  return id;
}

/**
 * Processes pending items from the aggregator outbox table.
 */
export async function processAggregatorOutbox(options?: { maxAttempts?: number; limit?: number }): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  const db = getDatabase();
  const maxAttempts = options?.maxAttempts || 5;
  const limit = options?.limit || 50;

  const items = db.prepare(`
    SELECT id, platform, external_order_id, action, payload_json, attempts
    FROM aggregator_outbox
    WHERE status = 'pending' AND attempts < ?
    ORDER BY created_at ASC
    LIMIT ?
  `).all(maxAttempts, limit) as Array<{
    id: string;
    platform: string;
    external_order_id: string;
    action: 'accept' | 'ready' | 'reject' | 'dispatch';
    payload_json: string;
    attempts: number;
  }>;

  let succeeded = 0;
  let failed = 0;

  for (const item of items) {
    const adapter = getAggregatorAdapter(item.platform);
    const timestamp = now();

    if (!adapter) {
      db.prepare(`
        UPDATE aggregator_outbox
        SET attempts = attempts + 1,
            status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE 'pending' END,
            last_error = ?,
            updated_at = ?
        WHERE id = ?
      `).run(maxAttempts, `No adapter registered for platform: ${item.platform}`, timestamp, item.id);
      failed++;
      continue;
    }

    let payload: any = {};
    try {
      payload = JSON.parse(item.payload_json);
    } catch {
      payload = {};
    }

    try {
      let result: AggregatorActionResult;
      switch (item.action) {
        case 'accept':
          result = await adapter.acceptOrder(item.external_order_id, Number(payload.prep_time_minutes) || 20);
          break;
        case 'ready':
          result = await adapter.markFoodReady(item.external_order_id);
          break;
        case 'reject':
          result = await adapter.rejectOrder(item.external_order_id, String(payload.reason || 'Cancelled by restaurant'));
          break;
        case 'dispatch':
          result = await adapter.dispatchOrder(item.external_order_id);
          break;
        default:
          result = { success: false, error: `Unknown aggregator action: ${item.action}` };
      }

      if (result.success) {
        db.prepare(`
          UPDATE aggregator_outbox
          SET status = 'sent',
              last_error = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(timestamp, item.id);
        succeeded++;
      } else {
        db.prepare(`
          UPDATE aggregator_outbox
          SET attempts = attempts + 1,
              status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE 'pending' END,
              last_error = ?,
              updated_at = ?
          WHERE id = ?
        `).run(maxAttempts, result.error || 'Outbound dispatch failed', timestamp, item.id);
        failed++;
      }
    } catch (err: any) {
      db.prepare(`
        UPDATE aggregator_outbox
        SET attempts = attempts + 1,
            status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE 'pending' END,
            last_error = ?,
            updated_at = ?
        WHERE id = ?
      `).run(maxAttempts, err.message || 'Unexpected error during dispatch', timestamp, item.id);
      failed++;
    }
  }

  return { processed: items.length, succeeded, failed };
}

/**
 * Enqueues an action to the outbox and attempts an immediate dispatch flush.
 */
export async function sendAggregatorOutboundAction(
  platform: string,
  externalOrderId: string,
  action: 'accept' | 'ready' | 'reject' | 'dispatch',
  payload: any = {},
): Promise<{ outbox_id: string; dispatched: boolean; status: string; error?: string }> {
  const outboxId = enqueueAggregatorOutbox(platform, externalOrderId, action, payload);

  try {
    await processAggregatorOutbox({ limit: 10 });
  } catch (err: any) {
    console.warn(`[Aggregator] Immediate outbox drain warning: ${err.message}`);
  }

  const db = getDatabase();
  const row = db.prepare('SELECT status, last_error FROM aggregator_outbox WHERE id = ?').get(outboxId) as any;

  return {
    outbox_id: outboxId,
    dispatched: row?.status === 'sent',
    status: row?.status || 'pending',
    error: row?.last_error || undefined,
  };
}
