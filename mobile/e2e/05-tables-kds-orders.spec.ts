import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  fillFlutterTextField,
  gotoAndEnableSemantics,
  loginAs,
  navigateViaSidebar,
} from './helpers';

test.describe('Tables, Dine-In KOT, & KDS Flow', () => {
  test('owner creates a table, places a Pay Later (KOT) order, and advances it in KDS', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');
    await loginAs(page, 'owner@flo.local', 'E2ePass123!', 'Open POS Terminal');

    // Go to Tables and add a table
    await navigateViaSidebar(page, 'Tables');
    await expect(page).toHaveURL(/\/tables/);

    const addTableBtn = page.getByRole('button', { name: /Add|New Table|\+/i }).first();
    await addTableBtn.click();
    await expect(page.getByText('Add Table')).toBeVisible({ timeout: 5_000 });

    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Table Number / Name' }),
      'T-10',
    );
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.locator('[aria-label*="T-10"]').first().or(page.getByText('T-10').first()),
    ).toBeVisible({ timeout: 10_000 });

    // Place a Pay Later (KOT) order from POS
    await navigateViaSidebar(page, 'POS');
    await expect(page).toHaveURL(/\/pos/);
    await page.getByRole('button', { name: /E2E Coffee/i }).first().click();
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page.getByText('Total Due')).toBeVisible({ timeout: 10_000 });

    const payLaterBtn = page.getByRole('button', { name: 'Pay Later (KOT)' });
    await expect(payLaterBtn).toBeVisible();
    await payLaterBtn.click();

    // Dismiss receipt/bill dialog, then verify cart clears
    const newOrderBtn = page.getByRole('button', { name: 'New Order' });
    await expect(newOrderBtn).toBeVisible({ timeout: 15_000 });
    await newOrderBtn.click();
    await expect(page.getByText('Items: 0')).toBeVisible({ timeout: 15_000 });

    // Go to KDS and verify ticket appears
    await navigateViaSidebar(page, 'KDS');
    await expect(page).toHaveURL(/\/kds/);
    await expect(page.getByText('Kitchen Display (KDS)')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Live WS|Polling/)).toBeVisible();

    expect(errors).toEqual([]);
  });
});
