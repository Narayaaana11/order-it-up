import { Page, expect } from '@playwright/test';

export function attachErrorCollectors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    errors.push(`PAGEERROR: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore benign browser favicon or websocket reconnect logs if any
      if (!text.includes('favicon.ico')) {
        errors.push(`CONSOLE_ERROR: ${text}`);
      }
    }
  });
  page.on('requestfailed', (req) => {
    const line = `REQUEST_FAILED: ${req.method()} ${req.url()} -> ${req.failure()?.errorText}`;
    console.log(line);
    errors.push(line);
  });
  page.on('request', (req) => {
    if (req.url().includes('/api/')) {
      console.log(`API_REQ: ${req.method()} ${req.url()}`);
    }
  });
  page.on('response', (res) => {
    if (res.url().includes('/api/')) {
      console.log(`API_RES: ${res.status()} ${res.url()}`);
    }
  });
  return errors;
}

export async function enableFlutterSemantics(page: Page) {
  const placeholder = page.locator('flt-semantics-placeholder');
  await placeholder.waitFor({ state: 'attached', timeout: 30_000 });
  await placeholder.dispatchEvent('click');
  // Wait briefly for semantic tree to populate
  await page.waitForTimeout(400);
}

export async function gotoAndEnableSemantics(page: Page, path = '/') {
  await page.goto(path);
  await enableFlutterSemantics(page);
}

export async function fillFlutterTextField(
  page: Page,
  locator: ReturnType<Page['locator']>,
  value: string,
) {
  const target = locator.last();
  await target.click();
  await page.waitForTimeout(100);
  // Select all & replace so it works on both <input> and flt-semantics textboxes
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  if (value.length > 0) {
    await page.keyboard.type(value);
  }
}

export async function loginAs(
  page: Page,
  email: string,
  password: string,
  expectedTextAfterLogin?: string,
) {
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible({ timeout: 20_000 });

  await fillFlutterTextField(
    page,
    page.getByRole('textbox', { name: 'you@business.com' }),
    email,
  );
  await fillFlutterTextField(
    page,
    page.getByRole('textbox', { name: 'Enter your password' }),
    password,
  );

  await page.getByRole('button', { name: 'Sign In' }).click();

  if (expectedTextAfterLogin) {
    await expect(
      page
        .getByText(expectedTextAfterLogin, { exact: false })
        .or(page.getByRole('button', { name: expectedTextAfterLogin }))
        .first(),
    ).toBeVisible({
      timeout: 20_000,
    });
  } else {
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeHidden({ timeout: 20_000 });
  }
  await page.waitForTimeout(400);
}

export async function navigateViaSidebar(page: Page, label: string) {
  const item = page.getByText(label, { exact: true }).first();
  await item.scrollIntoViewIfNeeded();
  await item.click();
  await page.waitForTimeout(500);
}

export async function logoutFromApp(page: Page) {
  const signOutBtn = page.getByRole('button', { name: /Sign Out/i }).first();
  await signOutBtn.click();
  // Confirm dialog has a Sign Out button
  const confirmBtn = page.getByRole('button', { name: /Sign Out|Confirm/i }).last();
  await expect(confirmBtn).toBeVisible({ timeout: 5_000 });
  await confirmBtn.click();
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible({ timeout: 15_000 });
}
