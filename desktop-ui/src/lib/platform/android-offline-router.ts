import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import { getAndroidDeviceInfo } from './android-bridge';
import {
  appendOfflineOrderItems,
  cacheAddonGroupsSnapshot,
  cacheCatalogSnapshot,
  cacheCustomersSnapshot,
  cacheTablesSnapshot,
  createOfflineOrder,
  deleteOutboxEvent,
  generateUuid,
  getCachedAddonGroups,
  getCachedCatalog,
  getCachedCustomers,
  getCachedTables,
  getOfflineOrderById,
  getOfflineOrderPayments,
  getOfflineReportSummary,
  listOfflineCashClosures,
  listOfflineOrders,
  listOutboxEvents,
  recordOfflineCashClosure,
  recordOfflinePayment,
  recordOfflineRefund,
  retryOutboxEvent,
  updateOfflineOrderStatus,
  upsertOfflineCategory,
  upsertOfflineProduct,
} from './android-db';
import { refreshAndroidOutboxStats } from './android-sync';

function getSessionContext(): {
  organizationId: string;
  branchId: string;
  isStandaloneStall: boolean;
  tenantName: string;
} {
  if (typeof window === 'undefined') {
    return { organizationId: 'offline-stall', branchId: 'default', isStandaloneStall: true, tenantName: 'Event Stall POS' };
  }
  let organizationId = 'offline-stall';
  let tenantName = 'Event Stall POS';
  try {
    const raw = localStorage.getItem('tenant');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id) organizationId = String(parsed.id);
      if (parsed?.business_name || parsed?.name) tenantName = String(parsed.business_name || parsed.name);
    }
  } catch {}
  const branchId = localStorage.getItem('selected_branch_id') || 'default';
  const isStandaloneStall = localStorage.getItem('oiu_auth_mode') === 'offline_stall' || organizationId === 'offline-stall';
  return { organizationId, branchId, isStandaloneStall, tenantName };
}

function normalizePath(rawUrl: string): string {
  const withoutOrigin = rawUrl.replace(/^https?:\/\/[^/]+/i, '');
  const pathOnly = withoutOrigin.split('?')[0] || '/';
  return pathOnly.startsWith('/api/') ? pathOnly.slice(4) : pathOnly;
}

function parseBody(data: unknown): Record<string, any> {
  if (!data) return {};
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return {};
    }
  }
  return typeof data === 'object' ? (data as Record<string, any>) : {};
}

function makeResponse(config: AxiosRequestConfig, data: unknown, status = 200): AxiosResponse {
  return {
    data,
    status,
    statusText: status === 201 ? 'Created' : 'OK',
    headers: { 'x-oiu-offline-sqlite': 'true' },
    config: config as any,
  };
}

export async function cacheOnlineResponseToAndroidDb(rawUrl: string | undefined, data: any): Promise<void> {
  if (!rawUrl || !data) return;
  const path = normalizePath(rawUrl);
  const { organizationId, branchId } = getSessionContext();
  try {
    if (path === '/pos/bootstrap') {
      const cats = Array.isArray(data?.categories) ? data.categories : [];
      const prods = Array.isArray(data?.products) ? data.products : [];
      const tbls = Array.isArray(data?.tables) ? data.tables : [];
      const groups = Array.isArray(data?.addon_groups) ? data.addon_groups : [];
      await cacheCatalogSnapshot(organizationId, cats, prods);
      if (tbls.length > 0) await cacheTablesSnapshot(branchId, tbls);
      if (groups.length > 0) await cacheAddonGroupsSnapshot(organizationId, groups);
    } else if (path === '/categories' && Array.isArray(data?.categories)) {
      await cacheCatalogSnapshot(organizationId, data.categories, []);
    } else if (path === '/products' && Array.isArray(data?.products)) {
      await cacheCatalogSnapshot(organizationId, [], data.products);
    } else if (path === '/tables' && Array.isArray(data?.tables)) {
      await cacheTablesSnapshot(branchId, data.tables);
    } else if (path === '/customers' && Array.isArray(data?.customers)) {
      await cacheCustomersSnapshot(organizationId, data.customers);
    } else if (path === '/addon-groups' && Array.isArray(data?.addon_groups || data?.groups)) {
      await cacheAddonGroupsSnapshot(organizationId, data.addon_groups || data.groups);
    }
  } catch {
    // Best-effort offline catalog warm-up
  }
}

export async function routeOfflineAndroidRequest(config: AxiosRequestConfig): Promise<AxiosResponse | null> {
  const method = String(config.method || 'get').toUpperCase();
  const path = normalizePath(String(config.url || '/'));
  const { organizationId, branchId, isStandaloneStall, tenantName } = getSessionContext();
  const enqueueSync = !isStandaloneStall;
  const deviceInfo = await getAndroidDeviceInfo().catch(() => null);
  const terminalId = deviceInfo?.deviceId || 'android-terminal';

  // ── Catalog & Settings Reads ────────────────────────────────────────────────
  if (method === 'GET' && path === '/pos/bootstrap') {
    const { categories, products } = await getCachedCatalog(organizationId);
    const tables = await getCachedTables(branchId);
    const addonGroups = await getCachedAddonGroups(organizationId);
    return makeResponse(config, {
      business: {
        id: organizationId,
        name: tenantName,
        business_name: tenantName,
        billing_type: 'prepaid',
        tables_required: tables.length > 0,
      },
      settings: { business_name: tenantName, offline_mode: 'true' },
      categories,
      products,
      tables,
      addon_groups: addonGroups,
    });
  }
  if (method === 'GET' && path === '/settings/business') {
    return makeResponse(config, {
      id: organizationId,
      name: tenantName,
      business_name: tenantName,
      billing_type: 'prepaid',
      tables_required: false,
    });
  }
  if (method === 'GET' && path === '/held-orders') {
    return makeResponse(config, { held_orders: [], orders: [] });
  }
  if (method === 'GET' && path === '/categories') {
    const { categories } = await getCachedCatalog(organizationId);
    return makeResponse(config, { categories });
  }
  if (method === 'GET' && path === '/products') {
    const { products } = await getCachedCatalog(organizationId);
    return makeResponse(config, { products });
  }
  if (method === 'GET' && path === '/tables') {
    const tables = await getCachedTables(branchId);
    return makeResponse(config, { tables });
  }
  if (method === 'GET' && path === '/customers') {
    const customers = await getCachedCustomers(organizationId);
    return makeResponse(config, { customers });
  }
  if (method === 'GET' && path === '/addon-groups') {
    const addonGroups = await getCachedAddonGroups(organizationId);
    return makeResponse(config, { addon_groups: addonGroups, groups: addonGroups });
  }
  if (method === 'GET' && path === '/settings') {
    return makeResponse(config, { settings: { business_name: tenantName, offline_mode: 'true' } });
  }
  if (method === 'GET' && path === '/settings/loyalty') {
    return makeResponse(config, { loyalty_enabled: false });
  }
  if (method === 'GET' && path === '/settings/discount') {
    return makeResponse(config, { discount_mode: 'percentage', requires_approval: false });
  }
  if (method === 'GET' && path === '/settings/pos_auto_lock_minutes') {
    return makeResponse(config, { value: '0' });
  }
  if (method === 'GET' && path === '/payment-methods') {
    return makeResponse(config, { payment_methods: [] });
  }
  if (method === 'POST' && path === '/tax/preview') {
    const body = parseBody(config.data);
    const { products } = await getCachedCatalog(organizationId);
    const prodMap = new Map(products.map((p: any) => [String(p.id), p]));
    const rawItems: any[] = Array.isArray(body.items) ? body.items : [];
    let storeCountry = 'IN';
    try {
      const rawTenant = typeof window !== 'undefined' ? localStorage.getItem('tenant') : null;
      if (rawTenant) {
        const parsedTenant = JSON.parse(rawTenant);
        if (parsedTenant?.country) storeCountry = String(parsedTenant.country).toUpperCase();
      }
    } catch {}
    const isIndia = storeCountry === 'IN';
    let subtotal = 0;
    let rawTaxAmount = 0;
    let inclusiveTaxTotal = 0;
    const rateBuckets = new Map<number, number>();
    const previewItems = rawItems.map((it) => {
      const prod: any = prodMap.get(String(it.product_id)) || {};
      const qty = Number(it.quantity || 1);
      const basePrice = Number(prod.price ?? prod.base_price ?? 0);
      const addonsTotal = Array.isArray(it.addons)
        ? it.addons.reduce((s: number, a: any) => s + Number(a.price || 0) * Number(a.quantity || 1), 0)
        : 0;
      const lineSub = (basePrice + addonsTotal) * qty;
      const taxRate = Number(prod.tax_rate ?? 0);
      const taxType = prod.tax_type === 'inclusive' ? 'inclusive' : 'exclusive';
      const lineTax = taxRate > 0
        ? taxType === 'inclusive'
          ? Number((lineSub - lineSub / (1 + taxRate / 100)).toFixed(2))
          : Number(((lineSub * taxRate) / 100).toFixed(2))
        : 0;
      subtotal += lineSub;
      rawTaxAmount += lineTax;
      if (taxType === 'inclusive') inclusiveTaxTotal += lineTax;
      if (taxRate > 0) rateBuckets.set(taxRate, (rateBuckets.get(taxRate) || 0) + lineTax);
      const itemBreakdown = taxRate > 0
        ? isIndia
          ? [
              { title: 'CGST', rate: Number((taxRate / 2).toFixed(2)), amount: Number((lineTax / 2).toFixed(2)) },
              { title: 'SGST', rate: Number((taxRate / 2).toFixed(2)), amount: Number((lineTax - Number((lineTax / 2).toFixed(2))).toFixed(2)) },
            ]
          : [{ title: 'Tax', rate: taxRate, amount: lineTax }]
        : [];
      return {
        product_id: it.product_id,
        name: String(prod.name || 'Item'),
        quantity: qty,
        tax_type: taxType,
        tax_rate: taxRate,
        tax_amount: lineTax,
        tax_breakdown: itemBreakdown,
      };
    });
    let discountAmount = 0;
    if (body.discount_type === 'percentage' && Number(body.discount_value) > 0) {
      discountAmount = Number(((subtotal * Number(body.discount_value)) / 100).toFixed(2));
    } else if (body.discount_type === 'amount' && Number(body.discount_value) > 0) {
      discountAmount = Math.min(subtotal, Number(body.discount_value));
    }
    const discountedSubtotal = Math.max(0, subtotal - discountAmount);
    // Apply discount proportionally to tax to match backend tax authority.
    const taxRatio = subtotal > 0 ? discountedSubtotal / subtotal : 1;
    const taxAmount = Number((rawTaxAmount * taxRatio).toFixed(2));
    const exclusiveTax = Number(((rawTaxAmount - inclusiveTaxTotal) * taxRatio).toFixed(2));
    const summaryBreakdown: Array<{ title: string; rate: number; amount: number }> = [];
    for (const [rate, amt] of rateBuckets.entries()) {
      const scaled = Number((amt * taxRatio).toFixed(2));
      if (isIndia) {
        const half = Number((scaled / 2).toFixed(2));
        summaryBreakdown.push({ title: 'CGST', rate: Number((rate / 2).toFixed(2)), amount: half });
        summaryBreakdown.push({ title: 'SGST', rate: Number((rate / 2).toFixed(2)), amount: Number((scaled - half).toFixed(2)) });
      } else {
        summaryBreakdown.push({ title: 'Tax', rate, amount: scaled });
      }
    }
    const packagingCharge = Number(body.packaging_charge || 0);
    const total = Number((discountedSubtotal + exclusiveTax + packagingCharge).toFixed(2));
    return makeResponse(config, {
      items: previewItems,
      summary: {
        subtotal,
        discount_amount: discountAmount,
        discounted_subtotal: discountedSubtotal,
        tax_amount: taxAmount,
        tax_breakdown: summaryBreakdown,
        packaging_charge: packagingCharge,
        delivery_charge: 0,
        service_charge: 0,
        round_off: 0,
        total,
      },
    });
  }
  if (method === 'POST' && path === '/bills/generate') {
    const body = parseBody(config.data);
    const order = body.order_id ? await getOfflineOrderById(String(body.order_id)) : null;
    return makeResponse(config, {
      bill: order
        ? { ...order, bill_number: order.order_number, token_label: order.token_label }
        : { id: generateUuid(), bill_number: `OFF-${Date.now()}` },
    });
  }
  if (method === 'GET' && path === '/business') {
    return makeResponse(config, { business: { id: organizationId, name: tenantName, business_name: tenantName } });
  }
  if (method === 'GET' && (path === '/reports/summary' || path === '/reports/daily')) {
    const summary = await getOfflineReportSummary(organizationId, branchId);
    return makeResponse(config, { summary, ...summary });
  }

  // ── Catalog Writes ──────────────────────────────────────────────────────────
  if (method === 'POST' && path === '/categories') {
    const body = parseBody(config.data);
    const category = await upsertOfflineCategory(organizationId, body, enqueueSync, branchId, terminalId);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { category }, 201);
  }
  if (method === 'POST' && path === '/products') {
    const body = parseBody(config.data);
    const product = await upsertOfflineProduct(organizationId, body, enqueueSync, branchId, terminalId);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { product }, 201);
  }
  if ((method === 'PUT' || method === 'PATCH') && path.startsWith('/products/')) {
    const id = path.split('/')[2];
    const body = parseBody(config.data);
    const product = await upsertOfflineProduct(organizationId, { ...body, id }, enqueueSync, branchId, terminalId);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { product }, 200);
  }

  // ── Orders & Payments ───────────────────────────────────────────────────────
  if (method === 'GET' && path === '/orders') {
    let orders = await listOfflineOrders(organizationId, branchId, {
      status: config.params?.status,
      payment_status: config.params?.payment_status,
      limit: config.params?.per_page || config.params?.limit,
    });
    const search = String(config.params?.search || '').trim().toLowerCase();
    const tableFilter = config.params?.table_id ? String(config.params.table_id) : '';
    const typeFilter = config.params?.type || config.params?.order_type;
    const dateFilter = config.params?.date ? String(config.params.date).slice(0, 10) : '';
    if (search) {
      orders = orders.filter((o: any) =>
        String(o.order_number || '').toLowerCase().includes(search) ||
        String(o.id || '').toLowerCase().includes(search)
      );
    }
    if (tableFilter) orders = orders.filter((o: any) => String(o.table_id || '') === tableFilter);
    if (typeFilter) orders = orders.filter((o: any) => String(o.type || o.order_type || '') === String(typeFilter));
    if (dateFilter) orders = orders.filter((o: any) => String(o.created_at || '').slice(0, 10) === dateFilter);
    return makeResponse(config, { orders, total: orders.length });
  }
  if (method === 'POST' && path === '/orders') {
    const body = parseBody(config.data);
    const order = await createOfflineOrder(organizationId, branchId, terminalId, body, enqueueSync);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { order, id: order.id, order_number: order.order_number, token_number: order.token_number, token_label: order.token_label }, 201);
  }
  if (method === 'GET' && /^\/orders\/[^/]+$/.test(path)) {
    const orderId = path.split('/')[2];
    const order = await getOfflineOrderById(orderId);
    if (!order) return makeResponse(config, { error: 'Order not found' }, 404);
    return makeResponse(config, { order, ...order });
  }
  if (method === 'GET' && /^\/orders\/[^/]+\/payments$/.test(path)) {
    const orderId = path.split('/')[2];
    const payments = await getOfflineOrderPayments(orderId);
    return makeResponse(config, { payments });
  }
  if (method === 'POST' && /^\/orders\/[^/]+\/payments$/.test(path)) {
    const orderId = path.split('/')[2];
    const body = parseBody(config.data);
    const result = await recordOfflinePayment(organizationId, branchId, terminalId, orderId, body, enqueueSync);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, result, 201);
  }
  if (method === 'POST' && /^\/bills\/[^/]+\/(payment|payments)$/.test(path)) {
    const billId = path.split('/')[2];
    const body = parseBody(config.data);
    const orderId = String(body.order_id || billId);
    const result = await recordOfflinePayment(organizationId, branchId, terminalId, orderId, body, enqueueSync);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, result, 200);
  }
  if (method === 'PATCH' && /^\/orders\/[^/]+\/status$/.test(path)) {
    const orderId = path.split('/')[2];
    const body = parseBody(config.data);
    const order = await updateOfflineOrderStatus(organizationId, branchId, terminalId, orderId, String(body.status || 'completed'), enqueueSync);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { order });
  }
  if (method === 'POST' && /^\/orders\/[^/]+\/items$/.test(path)) {
    const orderId = path.split('/')[2];
    const body = parseBody(config.data);
    const items = Array.isArray(body.items) ? body.items : [];
    const order = await appendOfflineOrderItems(organizationId, branchId, terminalId, orderId, items, enqueueSync);
    if (!order) return makeResponse(config, { error: 'Order not found' }, 404);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { order }, 200);
  }
  if (method === 'POST' && /^\/orders\/[^/]+\/void$/.test(path)) {
    const orderId = path.split('/')[2];
    const order = await updateOfflineOrderStatus(organizationId, branchId, terminalId, orderId, 'cancelled', enqueueSync);
    if (!order) return makeResponse(config, { error: 'Order not found' }, 404);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { order });
  }
  if (method === 'POST' && path === '/refunds') {
    const body = parseBody(config.data);
    const refund = await recordOfflineRefund(organizationId, branchId, terminalId, body, enqueueSync);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { refund }, 201);
  }
  if (method === 'POST' && path === '/cash-closures') {
    const body = parseBody(config.data);
    const closure = await recordOfflineCashClosure(organizationId, branchId, terminalId, body, enqueueSync);
    if (enqueueSync) await refreshAndroidOutboxStats();
    return makeResponse(config, { closure }, 201);
  }
  if (method === 'GET' && path === '/cash-closures') {
    const closures = await listOfflineCashClosures(branchId);
    return makeResponse(config, { closures });
  }

  // ── Sync Outbox Inspection & Retry (SyncOutboxModal) ────────────────────────
  if (method === 'GET' && path === '/system/sync-outbox') {
    const events = await listOutboxEvents();
    return makeResponse(config, { events });
  }
  if (method === 'POST' && /^\/system\/sync-outbox\/[^/]+\/retry$/.test(path)) {
    const eventId = path.split('/')[3];
    await retryOutboxEvent(eventId);
    await refreshAndroidOutboxStats();
    return makeResponse(config, { ok: true });
  }
  if (method === 'DELETE' && /^\/system\/sync-outbox\/[^/]+$/.test(path)) {
    const eventId = path.split('/')[3];
    await deleteOutboxEvent(eventId);
    await refreshAndroidOutboxStats();
    return makeResponse(config, { ok: true });
  }

  return null;
}
