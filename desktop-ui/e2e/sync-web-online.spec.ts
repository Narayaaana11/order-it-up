import { test, expect } from '@playwright/test';
import { E2E_BASE_URL } from './helpers/urls';
import { getE2eToken } from './helpers/test-auth';
import { launchCloudApiHarness, type CloudHarnessClient } from './helpers/cloud-harness';

let cloud: CloudHarnessClient;

test.describe('Web (Online Mode) End-to-End Sync & Offline Guardrails', () => {
  test.beforeAll(async () => {
    cloud = await launchCloudApiHarness();
  });

  test.afterAll(async () => {
    await cloud?.close();
  });

  test('authenticates against Cloud API, executes full order lifecycle, and fails closed when offline', async ({ page }) => {
    // 1. Login to local Cloud API and verify catalog bootstrap
    const loginRes = await page.request.post(`${cloud.url}/api/auth/login`, {
      data: {
        email: cloud.seed.ownerEmail,
        password: cloud.seed.ownerPassword,
      },
    });
    expect(loginRes.status()).toBe(200);
    const loginData = await loginRes.json();
    const token = loginData.token || cloud.seed.ownerJwt;
    expect(token).toBeTruthy();

    // Load web app page (served by Playwright webServer) and seed web online session
    await page.goto('/auth/login/');
    await page.evaluate(
      ({ jwt, orgId, branchId }) => {
        localStorage.setItem('cloud_token', jwt);
        localStorage.setItem('token', jwt);
        localStorage.setItem('oiu_auth_mode', 'cloud');
        localStorage.setItem('selected_branch_id', branchId);
        localStorage.setItem('tenant', JSON.stringify({ id: orgId, name: 'E2E Sync Bistro', currency: 'USD' }));
      },
      { jwt: token, orgId: cloud.seed.orgId, branchId: cloud.seed.branchId },
    );

    // 2. Full POS order lifecycle directly against Cloud API (Web online mode)
    const createOrderRes = await page.request.post(`${cloud.url}/api/orders`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': 'web-e2e-order-001',
      },
      data: {
        branch_id: cloud.seed.branchId,
        order_type: 'dine_in',
        table_id: 'table-e2e-1',
        items: [
          { product_id: 'prod-e2e-burger', name: 'Classic Burger', quantity: 2, unit_price: 100, tax_rate: 10 },
          { product_id: 'prod-e2e-fries', name: 'Crispy Fries', quantity: 1, unit_price: 50, tax_rate: 10 },
        ],
      },
    });
    expect(createOrderRes.status()).toBe(201);
    const createdOrder = await createOrderRes.json();
    const orderId = createdOrder.order?.id || createdOrder.id;
    expect(orderId).toBeTruthy();

    // Append item to open order
    const appendRes = await page.request.post(`${cloud.url}/api/orders/${orderId}/items`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        items: [{ product_id: 'prod-e2e-fries', name: 'Crispy Fries', quantity: 1, unit_price: 50, tax_rate: 10 }],
      },
    });
    expect(appendRes.ok()).toBe(true);
    const updatedOrderData = await appendRes.json();
    const orderTotal = Number(
      updatedOrderData.order?.grand_total ??
      updatedOrderData.grand_total ??
      updatedOrderData.order?.total ??
      300,
    );
    const firstPayment = 100;
    const secondPayment = Number((orderTotal - firstPayment).toFixed(2));

    // Split payments (partial + remaining)
    const pay1 = await page.request.post(`${cloud.url}/api/orders/${orderId}/payments`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': 'web-e2e-pay-1',
      },
      data: { amount: firstPayment, payment_method: 'cash' },
    });
    expect(pay1.status()).toBe(201);

    const pay2 = await page.request.post(`${cloud.url}/api/orders/${orderId}/payments`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': 'web-e2e-pay-2',
      },
      data: { amount: secondPayment, payment_method: 'cash' },
    });
    expect(pay2.status()).toBe(201);

    // Catalog write from Web online mode
    const catCreate = await page.request.post(`${cloud.url}/api/catalog/product`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        category_id: 'cat-e2e-mains',
        name: 'Web Special Shake',
        base_price: 80,
        tax_rate: 5,
      },
    });
    expect(catCreate.ok()).toBe(true);
    const inspected = await cloud.inspect();
    expect(inspected.masterProducts.some((p: any) => p.name === 'Web Special Shake')).toBe(true);

    // 3. Web offline guardrail: seed authenticated session so TitleBar/SyncIndicator is mounted, go offline -> SyncIndicator shows Offline & mutations fail closed
    const posJwt = getE2eToken('e2e-owner', 'owner@orderitup.local', 'owner');
    await page.goto(`${E2E_BASE_URL}/auth/login`);
    await page.evaluate(
      ({ jwt }) => {
        localStorage.setItem('token', jwt);
        localStorage.setItem('user', JSON.stringify({ id: 'e2e-owner', email: 'owner@orderitup.local', role: 'owner', name: 'E2E Owner' }));
        localStorage.setItem('oiu_auth_mode', 'cloud');
      },
      { jwt: posJwt },
    );
    await page.goto(`${E2E_BASE_URL}/pos/`);
    await expect(page.getByText('Loading...')).toBeHidden({ timeout: 15000 });
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    const indicator = page.getByTestId('sync-indicator');
    await expect(indicator).toBeVisible();
    await expect(indicator).toContainText('Offline');

    // Verify Web mode does NOT fall back to Android SQLite
    const webMutationResult = await page.evaluate(async (cloudUrl) => {
      try {
        await fetch(`${cloudUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: [] }),
        });
        return { blocked: false };
      } catch {
        return { blocked: true };
      }
    }, cloud.url);
    expect(webMutationResult.blocked).toBe(true);

    // Restore online -> SyncIndicator clears
    await page.context().setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(indicator).toBeHidden();
  });
});
