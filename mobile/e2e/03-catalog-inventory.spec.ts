import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  fillFlutterTextField,
  gotoAndEnableSemantics,
  loginAs,
  navigateViaSidebar,
} from './helpers';

test.describe('Catalog & Inventory CRUD', () => {
  test('owner views products, creates a new product, searches it, and checks addon groups & inventory', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');
    await loginAs(page, 'owner@flo.local', 'E2ePass123!', 'Open POS Terminal');

    await navigateViaSidebar(page, 'Products');
    await expect(page).toHaveURL(/\/products/);
    await expect(page.locator('[aria-label*="E2E Coffee"]').first()).toBeVisible({ timeout: 15_000 });

    // Open Add Product dialog
    await page.getByRole('button', { name: 'Add Product' }).click();
    await expect(page.getByText('Add Product').first()).toBeVisible({ timeout: 5_000 });

    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Product Name *' }),
      'E2E Croissant',
    );
    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Price *' }),
      '85',
    );
    await page.getByRole('button', { name: 'Create' }).click();

    // Verify new product appears in list
    await expect(page.locator('[aria-label*="E2E Croissant"]').first()).toBeVisible({
      timeout: 10_000,
    });

    // Search for Croissant
    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Search products...' }),
      'Croissant',
    );
    await expect(page.locator('[aria-label*="E2E Croissant"]').first()).toBeVisible();

    // Check Addon Groups & Inventory ChoiceChips
    await page.getByRole('checkbox', { name: 'Addon Groups' }).click();
    await expect(page).toHaveURL(/\/addon-groups/);
    await page.waitForTimeout(400);

    await page.getByRole('checkbox', { name: 'Inventory' }).click();
    await expect(page).toHaveURL(/\/inventory/);
    await page.waitForTimeout(400);

    expect(errors).toEqual([]);
  });
});
