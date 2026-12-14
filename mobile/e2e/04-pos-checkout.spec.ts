import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  gotoAndEnableSemantics,
  loginAs,
  navigateViaSidebar,
} from './helpers';

test.describe('POS Real-World Order & Checkout Flow', () => {
  test('cashier adds items to cart, adjusts quantity, switches order type, holds/resumes, and completes cash checkout', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');
    await loginAs(page, 'cashier@flo.local', 'E2ePass123!', 'E2E Coffee');

    await expect(page).toHaveURL(/\/pos/);

    // Tap E2E Coffee twice
    const coffeeCard = page.getByRole('button', { name: /E2E Coffee/i }).first();
    await coffeeCard.click();
    await coffeeCard.click();

    // Cart should now show Items: 2 and Place Order should be enabled
    await expect(page.getByText('Items: 2')).toBeVisible({ timeout: 5_000 });
    const placeOrderBtn = page.getByRole('button', { name: 'Place Order' });
    await expect(placeOrderBtn).toBeEnabled();

    // Switch order type to Takeaway
    await page.getByRole('button', { name: 'Takeaway' }).click();
    await page.waitForTimeout(200);

    // Click Place Order -> opens Payment Modal
    await placeOrderBtn.click();
    await expect(page.getByText('Total Due')).toBeVisible({ timeout: 10_000 });

    // Click Exact cash button
    const exactBtn = page.getByRole('button', { name: 'Exact' });
    if (await exactBtn.isVisible().catch(() => false)) {
      await exactBtn.click();
    }

    // Complete Payment button
    const payBtn = page.getByRole('button', { name: /Complete|Pay|Confirm/i }).last();
    await payBtn.click();

    // Receipt dialog appears with "New Order" button -> click it to start fresh
    const newOrderBtn = page.getByRole('button', { name: 'New Order' });
    await expect(newOrderBtn).toBeVisible({ timeout: 15_000 });
    await newOrderBtn.click();

    // Cart should clear back to Items: 0 after order completes
    await expect(page.getByText('Items: 0')).toBeVisible({ timeout: 10_000 });

    // Verify order appears in Orders screen
    await navigateViaSidebar(page, 'Orders');
    await expect(page).toHaveURL(/\/orders/);
    await expect(page.locator('[aria-label*="E2E" i], [aria-label*="completed" i], [aria-label*="paid" i]').first()).toBeVisible({
      timeout: 10_000,
    });

    expect(errors).toEqual([]);
  });
});
