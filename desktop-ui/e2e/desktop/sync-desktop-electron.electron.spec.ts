import { expect, test } from '@playwright/test';
import { createNativeElectronHarness, type NativeElectronHarness } from './native-harness';

test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);

let harness: NativeElectronHarness;

test.beforeAll(async () => {
  harness = await createNativeElectronHarness();
});

test.afterAll(async () => {
  await harness?.close().catch(() => {});
});

test('Electron Desktop POS mounts renderer, exposes electronAPI, and serves local sync-status/outbox', async () => {
  await expect(harness.page.getByTestId('desktop-drag-surface')).toBeVisible();

  const runtime = await harness.page.evaluate(async () => {
    const api = window.electronAPI;
    if (!api) throw new Error('electronAPI not exposed');
    const status = await api.getStatus();
    return { platform: api.platform, hasStatus: Boolean(status) };
  });
  expect(runtime.hasStatus).toBe(true);

  const health = await harness.page.request.get(`http://127.0.0.1:${harness.ports.main}/api/health`);
  expect(health.ok()).toBe(true);

  const syncStatus = await harness.page.request.get(`http://127.0.0.1:${harness.ports.main}/api/system/sync-status`);
  expect(syncStatus.ok()).toBe(true);
  const syncStatusBody = await syncStatus.json();
  expect(typeof syncStatusBody.pendingCount).toBe('number');
});
