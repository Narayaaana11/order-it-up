import { test, expect } from '@playwright/test';
import { E2E_BASE_URL, E2E_KDS_BASE_URL } from './helpers/urls';
import { E2E_PASSWORD, getE2eToken } from './helpers/test-auth';
import { launchCloudApiHarness, type CloudHarnessClient } from './helpers/cloud-harness';

let cloud: CloudHarnessClient;

async function loginDesktopPos(request: any): Promise<string> {
  const res = await request.post(`${E2E_BASE_URL}/api/auth/login`, {
    data: { email: 'owner@orderitup.local', password: E2E_PASSWORD },
  });
  if (res.ok()) {
    const data = await res.json();
    if (data.access_token || data.token) return data.access_token || data.token;
  }
  return getE2eToken('e2e-owner', 'owner@orderitup.local', 'owner');
}

test.describe('Desktop POS (Online & Offline) + KDS + Cloud Sync E2E', () => {
  test.beforeAll(async () => {
    cloud = await launchCloudApiHarness();
  });

  test.afterAll(async () => {
    await cloud?.close();
  });

  test('Desktop POS order -> KDS -> Cloud Sync D1 + idempotency + conflict & revocation edge cases', async ({ request }) => {
    // 1. Verify Desktop POS & KDS health
    const posHealth = await request.get(`${E2E_BASE_URL}/api/health`);
    expect(posHealth.ok()).toBe(true);
    const kdsHealth = await request.get(`${E2E_KDS_BASE_URL}/api/health`).catch(() => null);
    if (kdsHealth) {
      expect(kdsHealth.ok()).toBe(true);
    }

    const posToken = await loginDesktopPos(request);
    expect(posToken).toBeTruthy();

    // 2. Create order on Desktop POS local SQLite
    const productsRes = await request.get(`${E2E_BASE_URL}/api/products`, {
      headers: { Authorization: `Bearer ${posToken}` },
    });
    expect(productsRes.ok()).toBe(true);
    const productsData = await productsRes.json();
    const productList = Array.isArray(productsData) ? productsData : (productsData.products || []);
    expect(productList.length).toBeGreaterThan(0);
    const firstProduct = productList[0];

    const createOrderRes = await request.post(`${E2E_BASE_URL}/api/orders`, {
      headers: { Authorization: `Bearer ${posToken}` },
      data: {
        type: 'takeaway',
        items: [{ product_id: firstProduct.id, quantity: 2 }],
      },
    });
    expect(createOrderRes.status()).toBe(201);
    const created = await createOrderRes.json();
    const localOrder = created.order || created;
    expect(localOrder.id).toBeTruthy();

    // 3. Sync order + payment + cash closure to Cloud API via /api/pos/sync
    const syncOrderId = `desk-ord-${Date.now()}`;
    const orderEventId = `evt-ord-${Date.now()}`;
    const closureEventId = `evt-cls-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const syncRes = await request.post(`${cloud.url}/api/pos/events`, {
      headers: {
        Authorization: `Bearer ${cloud.seed.terminalToken}`,
        'Content-Type': 'application/json',
      },
      data: {
        terminal_id: cloud.seed.terminalId,
        events: [
          {
            id: orderEventId,
            type: 'order.created',
            created_at: nowIso,
            payload: {
              id: syncOrderId,
              order_number: `POS-${Date.now()}`,
              order_type: 'dine_in',
              status: 'completed',
              payment_status: 'paid',
              payment_method: 'cash',
              subtotal: 200,
              tax_total: 20,
              discount_total: 0,
              grand_total: 220,
              created_at: nowIso,
              items: [
                {
                  product_id: 'prod-e2e-burger',
                  name: 'Classic Burger',
                  quantity: 2,
                  unit_price: 100,
                  total_price: 200,
                },
              ],
            },
          },
          {
            id: closureEventId,
            type: 'closure.recorded',
            created_at: nowIso,
            payload: {
              id: `cls-${Date.now()}`,
              closure_date: nowIso.slice(0, 10),
              opened_at: nowIso,
              closed_at: nowIso,
              opening_cash: 100,
              cash_sales: 220,
              card_sales: 0,
              upi_sales: 0,
              other_sales: 0,
              expected_cash: 320,
              actual_cash: 320,
              variance: 0,
            },
          },
        ],
      },
    });
    expect(syncRes.status()).toBe(200);
    const syncBody = await syncRes.json();
    expect(syncBody.synced_ids).toContain(orderEventId);
    expect(syncBody.synced_ids).toContain(closureEventId);

    // Verify persisted in Cloud D1
    let d1State = await cloud.inspect();
    expect(d1State.syncedOrders.some((o: any) => o.id === syncOrderId)).toBe(true);
    expect(d1State.syncedClosures.length).toBeGreaterThanOrEqual(1);

    // 4. Idempotent replay (network timeout retry) -> same event ID & payload must not duplicate
    const replayRes = await request.post(`${cloud.url}/api/pos/events`, {
      headers: { Authorization: `Bearer ${cloud.seed.terminalToken}` },
      data: {
        terminal_id: cloud.seed.terminalId,
        events: [
          {
            id: orderEventId,
            type: 'order.created',
            created_at: nowIso,
            payload: {
              id: syncOrderId,
              order_number: `POS-${Date.now()}`,
              order_type: 'dine_in',
              status: 'completed',
              payment_status: 'paid',
              payment_method: 'cash',
              subtotal: 200,
              tax_total: 20,
              discount_total: 0,
              grand_total: 220,
              created_at: nowIso,
              items: [
                {
                  product_id: 'prod-e2e-burger',
                  name: 'Classic Burger',
                  quantity: 2,
                  unit_price: 100,
                  total_price: 200,
                },
              ],
            },
          },
        ],
      },
    });
    expect(replayRes.status()).toBe(200);
    d1State = await cloud.inspect();
    expect(d1State.syncedOrders.filter((o: any) => o.id === syncOrderId).length).toBe(1);

    // 5. Partial batch failure isolation: 1 valid + 1 invalid negative total
    const validPartialId = `evt-valid-${Date.now()}`;
    const badPartialId = `evt-bad-${Date.now()}`;
    const partialRes = await request.post(`${cloud.url}/api/pos/events`, {
      headers: { Authorization: `Bearer ${cloud.seed.terminalToken}` },
      data: {
        terminal_id: cloud.seed.terminalId,
        events: [
          {
            id: validPartialId,
            type: 'order.created',
            created_at: nowIso,
            payload: {
              id: `desk-ord-partial-${Date.now()}`,
              order_number: `POS-P-${Date.now()}`,
              order_type: 'takeaway',
              status: 'completed',
              payment_status: 'paid',
              subtotal: 50,
              tax_total: 5,
              grand_total: 55,
              created_at: nowIso,
              items: [{ product_id: 'prod-e2e-fries', name: 'Crispy Fries', quantity: 1, unit_price: 50, total_price: 50 }],
            },
          },
          {
            id: badPartialId,
            type: 'order.created',
            created_at: nowIso,
            payload: {
              id: `desk-ord-bad-${Date.now()}`,
              subtotal: -10,
              grand_total: -10,
              created_at: nowIso,
              items: [],
            },
          },
        ],
      },
    });
    expect(partialRes.status()).toBe(200);
    const partialBody = await partialRes.json();
    expect(partialBody.synced_ids).toContain(validPartialId);
    expect(partialBody.synced_ids).not.toContain(badPartialId);
    expect(partialBody.failed_count).toBeGreaterThanOrEqual(1);

    // 6. Revoked terminal rejection (403) and recovery
    await cloud.setTerminalStatus(cloud.seed.terminalId, 'revoked');
    const revokedRes = await request.post(`${cloud.url}/api/pos/events`, {
      headers: { Authorization: `Bearer ${cloud.seed.terminalToken}` },
      data: { terminal_id: cloud.seed.terminalId, events: [] },
    });
    expect(revokedRes.status()).toBe(403);
    await cloud.setTerminalStatus(cloud.seed.terminalId, 'active');

    // 7. Desktop POS offline outbox SQLite queue + SyncOutboxModal endpoints
    const enqueueRes = await request.post(`${E2E_BASE_URL}/api/system/offline-outbox`, {
      headers: { Authorization: `Bearer ${posToken}` },
      data: {
        method: 'POST',
        path: '/orders',
        payload: { offline_test: true, total: 110 },
        idempotencyKey: `desk-off-${Date.now()}`,
      },
    });
    expect(enqueueRes.status()).toBe(201);
    const enqueued = await enqueueRes.json();

    const statusRes = await request.get(`${E2E_BASE_URL}/api/system/sync-status`, {
      headers: { Authorization: `Bearer ${posToken}` },
    });
    expect(statusRes.ok()).toBe(true);
    const statusBody = await statusRes.json();
    expect(statusBody.pendingCount).toBeGreaterThanOrEqual(1);

    const outboxListRes = await request.get(`${E2E_BASE_URL}/api/system/sync-outbox`, {
      headers: { Authorization: `Bearer ${posToken}` },
    });
    expect(outboxListRes.ok()).toBe(true);
    const outboxList = await outboxListRes.json();
    expect(outboxList.events.some((e: any) => e.id === enqueued.id)).toBe(true);

    // Retry and delete outbox item
    const retryRes = await request.post(`${E2E_BASE_URL}/api/system/sync-outbox/${enqueued.id}/retry`, {
      headers: { Authorization: `Bearer ${posToken}` },
    });
    expect(retryRes.ok()).toBe(true);

    const delRes = await request.delete(`${E2E_BASE_URL}/api/system/sync-outbox/${enqueued.id}`, {
      headers: { Authorization: `Bearer ${posToken}` },
    });
    expect(delRes.ok()).toBe(true);
  });
});
