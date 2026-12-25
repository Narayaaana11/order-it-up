import { test, expect } from '@playwright/test';
import { E2E_BASE_URL, E2E_KDS_BASE_URL } from './helpers/urls';
import { E2E_PASSWORD } from './helpers/test-auth';

test('KDS renders ticket items on screen without React hydration #418', async ({ page }) => {
  const pageErrors: Error[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  // Intercept /api/kitchen/orders or /kds/orders to guarantee a deterministic order + UUID item
  await page.route('**/api/kds/orders*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        orders: [
          {
            id: 'ord-e2e-uuid-1',
            order_number: 'ORD-716038',
            type: 'dine_in',
            status: 'pending',
            created_at: new Date().toISOString(),
            items: [
              {
                id: 'item-e2e-uuid-1',
                order_id: 'ord-e2e-uuid-1',
                product_id: 'prod-1',
                product_name: 'Paneer Tikka',
                quantity: 2,
                status: 'pending',
              },
            ],
          },
        ],
        counts: { pending: 1, preparing: 0, ready: 0, served: 0 },
      }),
    });
  });

  await page.goto(`${E2E_KDS_BASE_URL}/kds-standalone`);
  await expect(page.getByTestId('kds-login-form')).toBeVisible();
  await page.getByTestId('kds-login-email').fill('manager@orderitup.local');
  await page.getByTestId('kds-login-password').fill('E2ePass123!');
  await page.getByTestId('kds-login-submit').click();
  await expect(page.getByTestId('kds-workspace')).toBeVisible();

  await expect(page.getByText('#ORD-716038')).toBeVisible();
  await expect(page.getByText('Paneer Tikka')).toBeVisible();

  expect(pageErrors.filter((e) => /Minified React error #418|Hydration failed/i.test(e.message))).toHaveLength(0);
  expect(consoleErrors.filter((m) => /Minified React error #418|Hydration failed/i.test(m))).toHaveLength(0);
});

test('Orders page exposes Order Details drawer, Receipt Preview modal, and Cancel Order modal', async ({ page }) => {
  const mockUser = { id: 'usr-e2e-1', name: 'Manager E2E', email: 'manager@orderitup.local', role: 'manager' };
  const mockTenant = { id: 'org-e2e-1', name: 'E2E Bistro', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata' };

  await page.route('**/auth/login', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ access_token: 'e2e-mock-jwt', user: mockUser, tenant: mockTenant }),
    });
  });
  await page.route('**/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: mockUser, tenant: mockTenant }),
    });
  });
  await page.route('**/branches*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ branches: [{ id: 'br-e2e-1', name: 'Main Branch' }] }),
    });
  });
  await page.route('**/orders*', async (route) => {
    const type = route.request().resourceType();
    if (type !== 'xhr' && type !== 'fetch') return route.continue();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        orders: [
          {
            id: 'ord-ui-test-1',
            order_number: 'ORD-UI-101',
            type: 'dine_in',
            status: 'active',
            payment_status: 'unpaid',
            subtotal: 250,
            tax_amount: 12.5,
            discount_amount: 0,
            total: 262.5,
            created_at: new Date().toISOString(),
            items: [
              { id: 'itm-1', product_name: 'Masala Dosa', quantity: 1, unit_price: 250, subtotal: 250, status: 'pending' },
            ],
          },
        ],
      }),
    });
  });

  await page.goto(`${E2E_BASE_URL}/auth/login`);
  await page.locator('#email').fill('manager@orderitup.local');
  await page.locator('#password').fill(E2E_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('/auth/login'), { timeout: 20000 });

  await page.goto(`${E2E_BASE_URL}/orders`);
  await page.getByRole('button', { name: 'All Dates' }).click();
  await expect(page.getByText('#ORD-UI-101')).toBeVisible({ timeout: 15000 });

  // Open Order Details drawer
  await page.getByTitle('Order details').first().click();
  await expect(page.getByText('Masala Dosa').first()).toBeVisible();
  await page.getByLabel('Close order details').click();

  // Open Receipt Preview modal
  await page.getByTitle('Receipt preview').first().click();
  await expect(page.getByText(/Receipt Preview/i)).toBeVisible();
  await page.getByLabel('Close receipt preview').click();

  // Open Cancel Order modal
  await page.getByRole('row', { name: /ORD-UI-101/ }).locator('button').last().click();
  await expect(page.locator('#cancelReason')).toBeVisible();
});
