import { test, expect } from '@playwright/test';
import {
  attachErrorCollectors,
  fillFlutterTextField,
  gotoAndEnableSemantics,
  loginAs,
  logoutFromApp,
} from './helpers';

test.describe('Authentication & Role-Based Routing', () => {
  test('shows error on invalid credentials', async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');

    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'you@business.com' }),
      'wrong@flo.local',
    );
    await fillFlutterTextField(
      page,
      page.getByRole('textbox', { name: 'Enter your password' }),
      'WrongPass123!',
    );
    await page.getByRole('button', { name: 'Sign In' }).click();

    // Should stay on login and display an error message (Flutter groups card text in aria-label)
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
    await expect(
      page.locator('[aria-label*="Invalid credentials" i]').first(),
    ).toBeVisible({ timeout: 10_000 });
    // Filter out expected 401 console error from the invalid login attempt
    const unexpectedErrors = errors.filter((e) => !e.includes('401 (Unauthorized)'));
    expect(unexpectedErrors).toEqual([]);
  });

  test('navigates to password recovery screen and back', async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');

    await page.getByRole('button', { name: /Forgot password/i }).click();
    await expect(page.getByText(/Recover|Reset/i).first()).toBeVisible({ timeout: 10_000 });

    // Go back to login
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible({ timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test('logs in as cashier, server, manager, and owner with correct landing routes', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await gotoAndEnableSemantics(page, '/');

    // Cashier -> /pos
    await loginAs(page, 'cashier@flo.local', 'E2ePass123!', 'E2E Coffee');
    await expect(page).toHaveURL(/\/pos/);
    await logoutFromApp(page);

    // Server -> /tables
    await loginAs(page, 'server@flo.local', 'E2ePass123!', 'Tables');
    await expect(page).toHaveURL(/\/tables/);
    await logoutFromApp(page);

    // Manager -> /pos
    await loginAs(page, 'manager@flo.local', 'E2ePass123!', 'E2E Coffee');
    await expect(page).toHaveURL(/\/pos/);
    await logoutFromApp(page);

    // Owner -> /dashboard
    await loginAs(page, 'owner@flo.local', 'E2ePass123!', 'Dashboard');
    await expect(page).toHaveURL(/\/dashboard/);

    expect(errors).toEqual([]);
  });
});
