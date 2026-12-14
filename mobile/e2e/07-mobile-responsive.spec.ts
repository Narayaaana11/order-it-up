import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  gotoAndEnableSemantics,
  loginAs,
} from './helpers';

test.describe('Mobile Phone Viewport Responsiveness', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('renders bottom navigation bar on mobile phone viewport and supports POS flow', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');
    await loginAs(page, 'cashier@flo.local', 'E2ePass123!', 'E2E Coffee');

    await expect(page).toHaveURL(/\/pos/);

    // Bottom navigation tabs should be visible on phone viewport
    await expect(page.getByRole('tab', { name: 'POS', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Tables', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Orders', exact: true })).toBeVisible();

    // Tap E2E Coffee on mobile POS
    await page.getByRole('button', { name: /E2E Coffee/i }).first().click();
    await expect(
      page.locator('[aria-label*="1" i]').first().or(page.getByText(/1\s*item|Items:\s*1|THB\s*60/i).first()),
    ).toBeVisible({
      timeout: 5_000,
    });

    expect(errors).toEqual([]);
  });
});
