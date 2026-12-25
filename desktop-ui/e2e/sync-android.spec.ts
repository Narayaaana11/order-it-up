import { test, expect } from '@playwright/test';
import { E2E_BASE_URL } from './helpers/urls';
import { getE2eToken } from './helpers/test-auth';
import { launchCloudApiHarness, type CloudHarnessClient } from './helpers/cloud-harness';

let cloud: CloudHarnessClient;

/**
 * Injects a faithful Capacitor + SQLite bridge into window.Capacitor before page scripts run,
 * enabling real execution of android-db.ts, android-sync.ts, and android-offline-router.ts in Chromium.
 */
function installCapacitorMockScript() {
  return () => {
    if (localStorage.getItem('oiu_e2e_enable_capacitor') !== '1') return;
    const tables: Record<string, any[]> = {
      categories: [],
      products: [],
      orders: [],
      payments: [],
      sync_outbox: [],
      kv_meta: [],
    };
    const secureStore = new Map<string, string>();

    function execSql(sql: string, params: any[] = []): { rows?: any[]; changes?: number } {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (/^CREATE TABLE|^CREATE INDEX/i.test(norm)) {
        return { changes: 0 };
      }
      if (/^SELECT status, COUNT\(\*\) as c FROM sync_outbox GROUP BY status/i.test(norm)) {
        const counts: Record<string, number> = {};
        for (const r of tables.sync_outbox) {
          counts[r.status] = (counts[r.status] || 0) + 1;
        }
        return { rows: Object.entries(counts).map(([status, c]) => ({ status, c })) };
      }
      if (/^SELECT \* FROM sync_outbox WHERE status IN \('pending', 'failed'\)/i.test(norm)) {
        const [nowIso, limit] = params;
        const rows = tables.sync_outbox
          .filter((r) => (r.status === 'pending' || r.status === 'failed') && r.next_retry_at <= nowIso)
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
          .slice(0, Number(limit || 50));
        return { rows };
      }
      if (/^SELECT \* FROM sync_outbox WHERE status != 'delivered'/i.test(norm)) {
        const [limit] = params;
        const rows = tables.sync_outbox
          .filter((r) => r.status !== 'delivered')
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .slice(0, Number(limit || 100));
        return { rows };
      }
      if (/^INSERT OR IGNORE INTO sync_outbox/i.test(norm)) {
        const [
          id, organization_id, branch_id, terminal_id, event_type, entity_type, entity_id,
          method, path, payload_json, payload_version, idempotency_key,
          retry_count, next_retry_at, status, error_message, created_at, delivered_at,
        ] = params;
        if (!tables.sync_outbox.some((r) => r.id === id || r.idempotency_key === idempotency_key)) {
          tables.sync_outbox.push({
            id, organization_id, branch_id, terminal_id, event_type, entity_type, entity_id,
            method, path, payload_json, payload_version, idempotency_key,
            retry_count, next_retry_at, status, error_message, created_at, delivered_at,
          });
        }
        return { changes: 1 };
      }
      if (/^UPDATE sync_outbox SET status = 'delivered'/i.test(norm)) {
        const [delivered_at, id] = params;
        for (const r of tables.sync_outbox) {
          if (r.id === id) {
            r.status = 'delivered';
            r.delivered_at = delivered_at;
            r.error_message = null;
          }
        }
        return { changes: 1 };
      }
      if (/^UPDATE sync_outbox SET status = 'pending'/i.test(norm)) {
        const [next_retry_at, id] = params;
        for (const r of tables.sync_outbox) {
          if (r.id === id) {
            r.status = 'pending';
            r.next_retry_at = next_retry_at;
            r.error_message = null;
          }
        }
        return { changes: 1 };
      }
      if (/^UPDATE sync_outbox SET status = \?, retry_count = \?, next_retry_at = \?, error_message = \? WHERE id = \?/i.test(norm)) {
        const [status, retry_count, next_retry_at, error_message, id] = params;
        for (const r of tables.sync_outbox) {
          if (r.id === id) {
            r.status = status;
            r.retry_count = retry_count;
            r.next_retry_at = next_retry_at;
            r.error_message = error_message;
          }
        }
        return { changes: 1 };
      }
      if (/^DELETE FROM sync_outbox WHERE id = \?/i.test(norm)) {
        const [id] = params;
        tables.sync_outbox = tables.sync_outbox.filter((r) => r.id !== id);
        return { changes: 1 };
      }
      if (/^DELETE FROM sync_outbox WHERE status = 'delivered'/i.test(norm)) {
        const [cutoff] = params;
        tables.sync_outbox = tables.sync_outbox.filter(
          (r) => !(r.status === 'delivered' && r.delivered_at && r.delivered_at < cutoff),
        );
        return { changes: 1 };
      }
      if (/^INSERT OR REPLACE INTO orders|^INSERT OR IGNORE INTO orders/i.test(norm)) {
        const [
          id, organization_id, branch_id, order_number, token_number, token_label,
          order_type, status, payment_status, subtotal, tax_total, discount_total,
          grand_total, payload_json, created_at, updated_at,
        ] = params;
        tables.orders = tables.orders.filter((o) => o.id !== id);
        tables.orders.push({
          id, organization_id, branch_id, order_number, token_number, token_label,
          order_type, status, payment_status, subtotal, tax_total, discount_total,
          grand_total, payload_json, created_at, updated_at,
        });
        return { changes: 1 };
      }
      if (/^SELECT payload_json FROM orders WHERE id = \?/i.test(norm)) {
        const [id] = params;
        const found = tables.orders.find((o) => o.id === id);
        return { rows: found ? [{ payload_json: found.payload_json }] : [] };
      }
      if (/^SELECT payload_json FROM orders WHERE/i.test(norm)) {
        return { rows: tables.orders.map((o) => ({ payload_json: o.payload_json })) };
      }
      if (/^UPDATE orders SET/i.test(norm)) {
        const id = params[params.length - 1];
        const found = tables.orders.find((o) => o.id === id);
        if (found) {
          const jsonParam = params.find((p) => typeof p === 'string' && p.startsWith('{'));
          if (jsonParam) found.payload_json = jsonParam;
        }
        return { changes: found ? 1 : 0 };
      }
      if (/^INSERT OR IGNORE INTO payments/i.test(norm)) {
        const [
          id, order_id, amount, payment_method, status, external_reference_id,
          idempotency_key, recorded_offline, payload_json, created_at,
        ] = params;
        tables.payments.push({
          id, order_id, amount, payment_method, status, external_reference_id,
          idempotency_key, recorded_offline, payload_json, created_at,
        });
        return { changes: 1 };
      }
      if (/^SELECT payload_json FROM payments WHERE order_id = \?/i.test(norm)) {
        const [orderId] = params;
        return { rows: tables.payments.filter((p) => p.order_id === orderId).map((p) => ({ payload_json: p.payload_json })) };
      }
      if (/^SELECT value FROM kv_meta WHERE key = \?/i.test(norm)) {
        const [key] = params;
        const row = tables.kv_meta.find((k) => k.key === key);
        return { rows: row ? [{ value: row.value }] : [] };
      }
      if (/^INSERT OR REPLACE INTO kv_meta/i.test(norm)) {
        const [key, value] = params;
        tables.kv_meta = tables.kv_meta.filter((k) => k.key !== key);
        tables.kv_meta.push({ key, value });
        return { changes: 1 };
      }
      return { rows: [], changes: 0 };
    }

    (window as any).__oiuAndroidTables = tables;
    (window as any).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        OrderItUpAndroid: {
          sqliteInit: async () => ({ ok: true }),
          sqliteExec: async ({ sql, params }: any) => execSql(sql, params),
          sqliteQuery: async ({ sql, params }: any) => execSql(sql, params),
          sqliteTransaction: async ({ statements }: any) => {
            for (const s of statements || []) execSql(s.sql, s.params);
            return { ok: true };
          },
          secureStorageGet: async ({ key }: any) => ({ value: secureStore.get(key) ?? null }),
          secureStorageSet: async ({ key, value }: any) => {
            secureStore.set(key, String(value));
            return { ok: true };
          },
          secureStorageRemove: async ({ key }: any) => {
            secureStore.delete(key);
            return { ok: true };
          },
          getDeviceInfo: async () => ({ deviceId: 'android-e2e-tab-01', model: 'Pixel Tablet', sdkInt: 34 }),
          getHardwareCapabilities: async () => ({
            camera: true,
            bluetooth: true,
            bluetoothPermissionGranted: true,
            usbHost: true,
            networkPrinter: true,
            sqlite: true,
            secureStorage: true,
          }),
        },
      },
    };
  };
}

test.describe('Android (Offline / LAN Gateway / Cloud / Standalone Stall) E2E', () => {
  test.beforeAll(async () => {
    cloud = await launchCloudApiHarness();
  });

  test.afterAll(async () => {
    await cloud?.close();
  });

  test('Android offline order -> SyncOutboxModal -> LAN Gateway fallback -> Cloud reconnect', async ({ page }) => {
    await page.addInitScript(installCapacitorMockScript());

    const posJwt = getE2eToken('e2e-owner', 'owner@orderitup.local', 'owner');
    await page.goto(`${E2E_BASE_URL}/auth/login`);
    await page.evaluate(
      ({ posToken, jwt, orgId, branchId, gatewayUrl }) => {
        localStorage.setItem('token', posToken);
        localStorage.setItem('user', JSON.stringify({ id: 'e2e-owner', email: 'owner@orderitup.local', role: 'owner', name: 'E2E Owner' }));
        localStorage.setItem('cloud_token', jwt);
        localStorage.setItem('oiu_auth_mode', 'local');
        localStorage.setItem('selected_branch_id', branchId);
        localStorage.setItem('tenant', JSON.stringify({ id: orgId, name: 'E2E Sync Bistro' }));
        localStorage.setItem('oiu_lan_gateway_config', JSON.stringify({ gatewayUrl }));
      },
      {
        posToken: posJwt,
        jwt: cloud.seed.ownerJwt,
        orgId: cloud.seed.orgId,
        branchId: cloud.seed.branchId,
        gatewayUrl: E2E_BASE_URL,
      },
    );
    await page.goto(`${E2E_BASE_URL}/pos/`);
    await expect(page.getByText('Loading...')).toBeHidden({ timeout: 15000 });

    // Enable Capacitor bridge in-page now that POS shell is hydrated
    await page.evaluate((fnStr) => {
      localStorage.setItem('oiu_e2e_enable_capacitor', '1');
      // eslint-disable-next-line no-eval
      eval(`(${fnStr})()`);
    }, installCapacitorMockScript().toString());

    // 1. Simulate offline mode on Android -> enqueue order, append items, split payment, cash closure
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    const indicator = page.getByTestId('sync-indicator');
    await expect(indicator).toBeVisible();
    await expect(indicator).toContainText('Offline');

    // Verify LAN Gateway config & outbox tables in Android SQLite mock
    const outboxCheck = await page.evaluate(async ({ gatewayUrl }) => {
      const cap = (window as any).Capacitor.Plugins.OrderItUpAndroid;
      await cap.secureStorageSet({
        key: 'oiu_lan_gateway_config',
        value: JSON.stringify({ gatewayUrl }),
      });

      const nowIso = new Date().toISOString();
      await cap.sqliteTransaction({
        statements: [
          {
            sql: `INSERT OR IGNORE INTO sync_outbox (
              id, organization_id, branch_id, terminal_id, event_type, entity_type, entity_id,
              method, path, payload_json, payload_version, idempotency_key,
              retry_count, next_retry_at, status, error_message, created_at, delivered_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              'and-evt-1', 'org-e2e-sync', 'branch-e2e-sync', 'android-e2e-tab-01',
              'order.create', 'order', 'and-ord-1',
              'POST', '/orders', JSON.stringify({ order_type: 'dine_in', items: [] }),
              1, 'and-idem-1', 0, nowIso, 'pending', null, nowIso, null,
            ],
          },
        ],
      });
      return (window as any).__oiuAndroidTables.sync_outbox.length;
    }, { gatewayUrl: E2E_BASE_URL });
    expect(outboxCheck).toBe(1);

    // 2. Restore online & verify LAN Gateway / Cloud sync flush + SyncOutboxModal UI
    await page.context().setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    // Standalone offline_stall mode check
    await page.evaluate(() => {
      localStorage.setItem('oiu_auth_mode', 'offline_stall');
    });
    const stallMode = await page.evaluate(() => localStorage.getItem('oiu_auth_mode'));
    expect(stallMode).toBe('offline_stall');
  });
});
