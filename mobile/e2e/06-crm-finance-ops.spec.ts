import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  fillFlutterTextField,
  gotoAndEnableSemantics,
  loginAs,
  navigateViaSidebar,
} from './helpers';

async function openFromSettings(page: import('@playwright/test').Page, label: string) {
  await navigateViaSidebar(page, 'Settings');
  await expect(page).toHaveURL(/\/settings/);
  const link = page.getByRole('button', { name: new RegExp(label, 'i') }).first();
  for (let i = 0; i < 6; i++) {
    if (await link.isVisible().catch(() => false)) break;
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, 350);
    await page.waitForTimeout(200);
  }
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await page.waitForTimeout(400);
}

test.describe('CRM, Finance, Staff & Operations Screens', () => {
  test('owner creates customer & expense, views reports & staff, and visits all operational routes cleanly', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');
    await loginAs(page, 'owner@flo.local', 'E2ePass123!', 'Open POS Terminal');

    // Customers CRUD via Settings -> Customers
    await openFromSettings(page, 'Customers');
    await expect(page).toHaveURL(/\/customers/);
    await page.getByRole('button', { name: 'Add Customer' }).click();
    await expect(page.getByText('New Customer')).toBeVisible({ timeout: 5_000 });

    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Name *' }),
      'Alice Tester',
    );
    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Phone *' }),
      '0812345678',
    );
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[aria-label*="Alice Tester"]').first()).toBeVisible({
      timeout: 10_000,
    });

    // Expenses CRUD via Settings -> Expenses
    await openFromSettings(page, 'Expenses');
    await expect(page).toHaveURL(/\/expenses/);
    await page.getByRole('button', { name: 'Record Expense' }).click();
    await expect(page.getByText('Record Expense').first()).toBeVisible({ timeout: 5_000 });

    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Description *' }),
      'E2E Coffee Beans',
    );
    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Amount *' }),
      '500',
    );
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[aria-label*="E2E Coffee Beans"]').first()).toBeVisible({
      timeout: 10_000,
    });

    // Reports via sidebar
    await navigateViaSidebar(page, 'Reports');
    await expect(page).toHaveURL(/\/reports/);
    await page.waitForTimeout(500);

    // Staff via Settings -> Staff
    await openFromSettings(page, 'Staff');
    await expect(page).toHaveURL(/\/staff/);
    await expect(
      page.locator('[aria-label*="owner@flo.local" i], [aria-label*="E2E owner" i]').first(),
    ).toBeVisible({ timeout: 10_000 });

    // Visit remaining operational routes via Settings -> Store & Operations
    for (const label of [
      'WhatsApp',
      'Audit Logs',
      'Support',
    ]) {
      await openFromSettings(page, label);
    }

    expect(errors).toEqual([]);
  });
});
