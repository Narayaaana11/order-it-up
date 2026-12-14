import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  gotoAndEnableSemantics,
  loginAs,
  navigateViaSidebar,
} from './helpers';

test.describe('Owner Dashboard & Settings', () => {
  test('owner dashboard loads KPIs and quick actions, and settings theme/server config work', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');
    await loginAs(page, 'owner@flo.local', 'E2ePass123!', 'Open POS Terminal');

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('[aria-label*="Recent Orders"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open POS Terminal' })).toBeVisible();

    // Navigate to Settings via sidebar
    await navigateViaSidebar(page, 'Settings');
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByRole('group', { name: 'Server & Sync' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Local POS (:3001)' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Appearance' })).toBeVisible();

    // Toggle theme to Dark and back to Light
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await page.waitForTimeout(200);

    // Save Server Config button works
    await page.getByRole('button', { name: 'Save Server Config' }).click();
    await expect(page.getByText('Server settings saved').first()).toBeVisible({ timeout: 5_000 });

    expect(errors).toEqual([]);
  });
});
