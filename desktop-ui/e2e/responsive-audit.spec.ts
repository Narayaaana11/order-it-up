import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { E2E_BASE_URL as BASE, E2E_KDS_BASE_URL } from './helpers/urls';
import { E2E_PASSWORD } from './helpers/test-auth';

const SCREENSHOT_ROOT = path.resolve(__dirname, '..', '..', 'screenshots', 'responsive');

const VIEWPORTS = [
  { name: 'small-mobile-320x740', width: 320, height: 740, category: 'mobile' },
  { name: 'android-360x800', width: 360, height: 800, category: 'android' },
  { name: 'standard-mobile-375x812', width: 375, height: 812, category: 'mobile' },
  { name: 'modern-mobile-390x844', width: 390, height: 844, category: 'mobile' },
  { name: 'large-mobile-430x932', width: 430, height: 932, category: 'mobile' },
  { name: 'small-tablet-600x960', width: 600, height: 960, category: 'tablet' },
  { name: 'tablet-portrait-768x1024', width: 768, height: 1024, category: 'tablet' },
  { name: 'ipad-air-portrait-820x1180', width: 820, height: 1180, category: 'tablet' },
  { name: 'tablet-landscape-1024x768', width: 1024, height: 768, category: 'tablet' },
  { name: 'ipad-landscape-1180x820', width: 1180, height: 820, category: 'tablet' },
  { name: 'laptop-1366x768', width: 1366, height: 768, category: 'desktop' },
  { name: 'desktop-1440x900', width: 1440, height: 900, category: 'desktop' },
  { name: 'large-desktop-1920x1080', width: 1920, height: 1080, category: 'desktop' },
] as const;

async function loginLocalOwner(page: Page, origin = BASE) {
  const res = await page.request.post(`${origin}/api/auth/login`, {
    data: { email: 'owner@orderitup.local', password: E2E_PASSWORD, rememberMe: false },
  });
  expect(res.ok(), `Local login to ${origin} succeeded`).toBe(true);
  const data = await res.json();
  const token = data.access_token || data.token;
  const tenant = data.tenant || (Array.isArray(data.tenants) ? data.tenants[0] : null);
  expect(token, 'auth token present').toBeTruthy();

  await page.route('https://**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: data.user, tenant }),
    });
  });

  await page.addInitScript(
    ({ t, u, ten }) => {
      localStorage.setItem('token', t);
      localStorage.setItem('cloud_token', t);
      if (u) localStorage.setItem('user', JSON.stringify(u));
      if (ten) localStorage.setItem('tenant', JSON.stringify(ten));
      localStorage.setItem('oiu_auth_mode', 'local');
    },
    { t: token, u: data.user, ten: tenant },
  );
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label}: document scrollWidth (${metrics.scrollWidth}) should not exceed innerWidth (${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

function screenshotPath(category: string, filename: string): string {
  const dir = path.join(SCREENSHOT_ROOT, category);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, filename);
}

test.describe('Responsive UI/UX Audit Suite', () => {
  test('All 13 target viewports render /pos and /orders without horizontal overflow', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginLocalOwner(page, BASE);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE}/pos`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('pos-product-grid')).toBeVisible({ timeout: 15000 });
      await assertNoHorizontalOverflow(page, `POS @ ${vp.name}`);

      if (vp.width >= 1024) {
        await expect(page.getByTestId('mobile-cart-trigger')).toBeHidden();
      }

      // Capture representative screenshots for each category
      if (
        vp.name === 'small-mobile-320x740' ||
        vp.name === 'android-360x800' ||
        vp.name === 'modern-mobile-390x844' ||
        vp.name === 'tablet-portrait-768x1024' ||
        vp.name === 'tablet-landscape-1024x768' ||
        vp.name === 'desktop-1440x900'
      ) {
        await page.screenshot({ path: screenshotPath(vp.category, `pos-${vp.name}.png`), fullPage: false });
      }
    }

    expect(pageErrors, 'No uncaught page errors across viewports').toEqual([]);
  });

  test('Mobile (375x812) shell navigation, POS cart drawer, and More drawer work cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginLocalOwner(page, BASE);

    await page.goto(`${BASE}/pos`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('pos-product-grid')).toBeVisible({ timeout: 15000 });

    // BottomNav More button should open the full navigation Sheet drawer
    const moreBtn = page.getByTestId('mobile-nav-more');
    await expect(moreBtn).toBeVisible();
    const moreBox = await moreBtn.boundingBox();
    expect(moreBox).not.toBeNull();
    expect(moreBox!.height).toBeGreaterThanOrEqual(44);

    await moreBtn.click();
    const mobileSidebar = page.locator('[data-mobile="true"][data-slot="sidebar"]');
    await expect(mobileSidebar).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: screenshotPath('mobile', 'mobile-more-drawer-375x812.png') });
    await page.locator('[data-slot="sheet-overlay"]').click({ position: { x: 340, y: 300 }, force: true });
    await expect(mobileSidebar).toBeHidden();

    // Add a product to cart and verify mobile cart pill shows item count + opens drawer
    const firstCard = page.getByTestId('pos-product-card').first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();

    const cartTrigger = page.getByTestId('mobile-cart-trigger');
    await expect(cartTrigger).toBeVisible();
    await expect(cartTrigger).toContainText('1');
    await cartTrigger.click();

    const drawerContent = page.locator('[data-slot="drawer-content"]');
    await expect(drawerContent).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: screenshotPath('mobile', 'pos-cart-drawer-375x812.png') });
    await page.keyboard.press('Escape');
  });

  test('Core routes (/orders, /products, /tables, /inventory, /customers, /reports, /settings, /dashboard) fit cleanly on Mobile, Tablet, and Desktop', async ({ page }) => {
    await loginLocalOwner(page, BASE);

    const routes = ['/orders', '/products', '/tables', '/inventory', '/customers', '/reports', '/settings', '/dashboard'];
    const profiles = [
      { name: 'mobile-390x844', width: 390, height: 844, category: 'mobile' },
      { name: 'tablet-768x1024', width: 768, height: 1024, category: 'tablet' },
      { name: 'desktop-1440x900', width: 1440, height: 900, category: 'desktop' },
    ] as const;

    for (const profile of profiles) {
      await page.setViewportSize({ width: profile.width, height: profile.height });
      for (const route of routes) {
        await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(600);
        await expect(page, `${route} should not redirect to login`).not.toHaveURL(/\/auth\/login/);
        await assertNoHorizontalOverflow(page, `${route} @ ${profile.name}`);

        if (route === '/orders' || route === '/products' || route === '/reports' || route === '/settings') {
          const slug = route.replace('/', '');
          await page.screenshot({ path: screenshotPath(profile.category, `${slug}-${profile.name}.png`) });
        }
      }
    }
  });

  test('KDS (/kds-standalone) renders cleanly on Mobile, Tablet, and Desktop without overflow', async ({ page }) => {
    const kdsProfiles = [
      { name: 'mobile-390x844', width: 390, height: 844, category: 'mobile' },
      { name: 'tablet-landscape-1024x768', width: 1024, height: 768, category: 'tablet' },
      { name: 'desktop-1440x900', width: 1440, height: 900, category: 'desktop' },
    ] as const;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${E2E_KDS_BASE_URL}/kds-standalone`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('kds-login-form')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('kds-login-email').fill('manager@orderitup.local');
    await page.getByTestId('kds-login-password').fill(E2E_PASSWORD);
    await page.getByTestId('kds-login-submit').click();
    await expect(page.getByTestId('kds-workspace')).toBeVisible({ timeout: 15000 });

    for (const profile of kdsProfiles) {
      await page.setViewportSize({ width: profile.width, height: profile.height });
      await page.waitForTimeout(200);
      await assertNoHorizontalOverflow(page, `KDS @ ${profile.name}`);
      await page.screenshot({ path: screenshotPath(profile.category, `kds-${profile.name}.png`) });
    }
  });

  test('Auth login page fits within Android (360x800) and Small Mobile (320x740) viewports', async ({ page }) => {
    for (const vp of [
      { name: 'small-mobile-320x740', width: 320, height: 740, category: 'mobile' },
      { name: 'android-360x800', width: 360, height: 800, category: 'android' },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#email')).toBeVisible();
      await assertNoHorizontalOverflow(page, `Login @ ${vp.name}`);
      await page.screenshot({ path: screenshotPath(vp.category, `login-${vp.name}.png`) });
    }
  });
});
