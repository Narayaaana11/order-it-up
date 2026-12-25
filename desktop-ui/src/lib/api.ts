import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { getCloudApiUrl } from '@/lib/urls';
import { useConnectionModeStore } from '@/store/connection-mode';
import { getActiveAndroidTransport, getCachedLanGatewayUrl, refreshAndroidOutboxStats } from '@/lib/platform/android-sync';
import { enqueueOutboxInTransaction } from '@/lib/platform/android-db';
import { cacheOnlineResponseToAndroidDb, routeOfflineAndroidRequest } from '@/lib/platform/android-offline-router';
import { getAndroidDeviceInfo } from '@/lib/platform/android-bridge';

let authRedirectInProgress = false;

function resolveCloudApiBase(): string {
  if (
    typeof window !== 'undefined' &&
    !isCapacitorEnvironment() &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    (window.location.port === '3001' ||
      (window.location.port === '3000' && process.env.NEXT_PUBLIC_OIU_USE_CLOUD_API === 'true'))
  ) {
    return `${window.location.origin}/cloud-proxy`;
  }
  if (process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL) {
    return process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL.replace(/\/$/, '');
  }
  if (
    typeof window !== 'undefined' &&
    !isElectronEnvironment() &&
    !isCapacitorEnvironment() &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1' &&
    window.location.port !== '3000'
  ) {
    return window.location.origin;
  }
  return getCloudApiUrl();
}

export const CLOUD_API_BASE = resolveCloudApiBase();

/**
 * Derives the WebSocket URL for real-time KDS/POS updates on the unified Oracle backend.
 */
export function getCloudWsUrl(
  channel: 'kds' | 'pos' = 'kds',
  params?: { token?: string; branchId?: string },
): string {
  const configuredWs = process.env.NEXT_PUBLIC_OIU_WS_URL;
  const base = configuredWs
    ? configuredWs.replace(/\/$/, '')
    : CLOUD_API_BASE.replace(/\/$/, '').replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
  const url = new URL(`${base}/ws/${channel}`);
  if (params?.token) url.searchParams.set('token', params.token);
  if (params?.branchId) url.searchParams.set('branch_id', params.branchId);
  return url.toString();
}

/**
 * Returns true if the frontend is running embedded inside the Electron desktop shell.
 */
export function isElectronEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as any).electronAPI ||
    (window as any).process?.versions?.electron ||
    navigator.userAgent.toLowerCase().includes('electron')
  );
}

/** Returns true inside the Android tablet WebView packaged with Capacitor. */
export function isCapacitorEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns true when API calls should target the Cloudflare Worker instead of
 * the local Express server (always on HTTPS web, or when NEXT_PUBLIC_OIU_USE_CLOUD_API=true).
 */
export function isCloudApiActive(): boolean {
  if (typeof window === 'undefined') {
    return process.env.NEXT_PUBLIC_OIU_USE_CLOUD_API === 'true';
  }
  const conn = useConnectionModeStore.getState();
  if (isCapacitorEnvironment()) {
    return conn.isOnline && getActiveAndroidTransport() === 'cloud';
  }
  if (conn.mode === 'local' || !conn.isOnline) {
    return false;
  }
  if (isElectronEnvironment() || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return conn.mode === 'cloud' && localStorage.getItem('oiu_auth_mode') === 'cloud';
  }
  if (process.env.NEXT_PUBLIC_OIU_USE_CLOUD_API === 'true') {
    return true;
  }
  return !(
    window.location.hostname.endsWith('.local') ||
    window.location.protocol === 'http:'
  );
}

function getLocalApiBaseUrl(): string {
  if (typeof window === 'undefined') return '/api';
  if (isCapacitorEnvironment()) {
    const gatewayUrl = getCachedLanGatewayUrl();
    if (gatewayUrl) return `${gatewayUrl}/api`;
    return CLOUD_API_BASE;
  }
  return `${window.location.origin}/api`;
}

export function getApiBaseUrl(): string {
  if (isCloudApiActive()) {
    return CLOUD_API_BASE;
  }
  return getLocalApiBaseUrl();
}

// Default API client (adapts to environment)
const api = axios.create({
  baseURL: getApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

// Dedicated Cloud Edge API client (always connects to Cloudflare Worker)
export const cloudApi = axios.create({
  baseURL: CLOUD_API_BASE,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

function attachAuthToken(instance: typeof api, forceCloud = false) {
  instance.interceptors.request.use((config) => {
    if (typeof window !== 'undefined') {
      const useCloud = forceCloud || isCloudApiActive();
      if (!forceCloud) {
        const reqUrl = String(config.url || '');
        // System outbox, sync status, and local setup endpoints always live on local Express (:3001)
        const isLocalSystem = reqUrl.startsWith('/system/') || reqUrl.startsWith('/auth/setup/');
        const resolvedBase = isLocalSystem || !useCloud ? getLocalApiBaseUrl() : CLOUD_API_BASE;
        config.baseURL = resolvedBase;
        // Local Express baseURL already ends with '/api'; strip duplicate '/api' prefix on caller URLs.
        if (resolvedBase.endsWith('/api') && (reqUrl.startsWith('/api/') || reqUrl.startsWith('/api?'))) {
          config.url = reqUrl.slice(4);
        }
      }
      const token = useCloud
        ? (localStorage.getItem('cloud_token') || localStorage.getItem('token'))
        : (localStorage.getItem('token') || localStorage.getItem('cloud_token'));
      if (token && !config.headers.Authorization) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      const isOfflineAndroid =
        isCapacitorEnvironment() &&
        (localStorage.getItem('oiu_auth_mode') === 'offline_stall' ||
          !navigator.onLine ||
          !useConnectionModeStore.getState().isOnline);
      if (isOfflineAndroid) {
        const reqUrl = String(config.url || '');
        if (!reqUrl.includes('/auth/') && !reqUrl.startsWith('/system/')) {
          config.adapter = async (cfg) => {
            const offlineRes = await routeOfflineAndroidRequest(cfg);
            if (offlineRes) return offlineRes;
            throw Object.assign(new Error('Offline SQLite: endpoint unavailable'), { code: 'ERR_NETWORK', config: cfg });
          };
        }
      }
    }
    return config;
  });
}

attachAuthToken(api, false);
attachAuthToken(cloudApi, true);

const inflightGetRequests = new Map<string, Promise<any>>();
const shortLivedGetCache = new Map<string, { expiresAt: number; response: any }>();

function installGetDeduplication(instance: typeof api) {
  const originalGet = instance.get.bind(instance);
  instance.get = ((url: string, config?: any) => {
    if (typeof window === 'undefined' || config?.signal) {
      return originalGet(url, config);
    }
    const useCloud = instance === cloudApi || isCloudApiActive();
    const token = useCloud
      ? (localStorage.getItem('cloud_token') || localStorage.getItem('token') || '')
      : (localStorage.getItem('token') || localStorage.getItem('cloud_token') || '');
    const branch = localStorage.getItem('selected_branch_id') || '';
    let tenantScope = '';
    try {
      const rawTenant = localStorage.getItem('tenant');
      if (rawTenant) tenantScope = String(JSON.parse(rawTenant)?.id || '');
    } catch {}
    const paramsKey = config?.params ? JSON.stringify(config.params) : '';
    const key = `${useCloud ? 'cloud' : 'local'}:${tenantScope}:${branch}:${token.slice(-12)}:${url}:${paramsKey}`;

    const isBootstrapMetadata = url === '/auth/me' || url === '/branches' || url === '/settings/kds_enabled' || url === '/settings/kds';
    if (isBootstrapMetadata) {
      const cached = shortLivedGetCache.get(key);
      if (cached && cached.expiresAt > Date.now()) {
        return Promise.resolve(cached.response);
      }
    }

    const inflight = inflightGetRequests.get(key);
    if (inflight) return inflight;

    const promise = originalGet(url, config)
      .then((res) => {
        if (isBootstrapMetadata) {
          shortLivedGetCache.set(key, { expiresAt: Date.now() + 2000, response: res });
        }
        return res;
      })
      .finally(() => {
        inflightGetRequests.delete(key);
      });
    inflightGetRequests.set(key, promise);
    return promise;
  }) as typeof instance.get;
}

installGetDeduplication(api);
installGetDeduplication(cloudApi);

function handleAuthError(error: any, isCloudClient = false) {
  if (error.response?.status === 401 && typeof window !== 'undefined') {
    const reqUrl = String(error.config?.url || '');
    const isLoginAttempt =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/platform-admin/login');
    if (isLoginAttempt) {
      return Promise.reject(error);
    }

    // A local-server 401 while signed into a Cloud session (e.g. ThemeSync)
    // must not wipe the Cloud token or kick the user back to /auth/login.
    if (!isCloudClient && localStorage.getItem('oiu_auth_mode') === 'cloud') {
      return Promise.reject(error);
    }

    const pathname = window.location.pathname;
    const isPublicOrAuth =
      pathname === '/' ||
      pathname.includes('/auth/login') ||
      pathname.startsWith('/setup') ||
      pathname.startsWith('/qr') ||
      pathname.startsWith('/kds') ||
      pathname.startsWith('/server-standalone');

    if (isCloudClient) {
      localStorage.removeItem('cloud_token');
    } else {
      localStorage.removeItem('token');
    }

    if (!isPublicOrAuth && !authRedirectInProgress) {
      authRedirectInProgress = true;
      localStorage.removeItem('token');
      localStorage.removeItem('cloud_token');
      localStorage.removeItem('oiu_auth_mode');
      localStorage.removeItem('tenant');
      localStorage.removeItem('user');
      window.location.replace('/auth/login');
    }
  }
  return Promise.reject(error);
}

// Handle network offline fallback + 401 responses without infinite refresh loops
api.interceptors.response.use(
  (response) => {
    const conn = useConnectionModeStore.getState();
    if (!conn.isOnline && typeof navigator !== 'undefined' && navigator.onLine) {
      conn.setOnline(true);
    }
    if (isCapacitorEnvironment()) {
      void cacheOnlineResponseToAndroidDb(response.config?.url, response.data);
    }
    return response;
  },
  async (err) => {
    const isNetworkError =
      typeof window !== 'undefined' &&
      (!err?.response || err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED');
    const wasCloudRequest = String(err?.config?.baseURL || '').includes('workers.dev') ||
      String(err?.config?.baseURL || '') === CLOUD_API_BASE;

    if (isNetworkError && isCapacitorEnvironment() && err?.config) {
      useConnectionModeStore.getState().setOnline(false);
      const offlineRes = await routeOfflineAndroidRequest(err.config).catch(() => null);
      if (offlineRes) return offlineRes;
    }

    if (isNetworkError && wasCloudRequest) {
      const conn = useConnectionModeStore.getState();
      conn.setOnline(false);
      if (isElectronEnvironment() && conn.mode === 'cloud') {
        conn.setMode('local', false);
      }

      const method = String(err?.config?.method || 'get').toLowerCase();
      const url = String(err?.config?.url || '');
      const isMutation = ['post', 'put', 'patch', 'delete'].includes(method);
      if (isElectronEnvironment() && isMutation && !url.includes('/auth/') && !url.startsWith('/system/')) {
        try {
          const parsedBody =
            typeof err?.config?.data === 'string'
              ? JSON.parse(err.config.data)
              : err?.config?.data;
          const idempotencyKey =
            err?.config?.headers?.['Idempotency-Key'] ||
            err?.config?.headers?.['idempotency-key'] ||
            undefined;
          await axios.post(`${getLocalApiBaseUrl()}/system/offline-outbox`, {
            method: method.toUpperCase(),
            path: url,
            payload: parsedBody ?? {},
            ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : {}),
          });
          conn.setSyncStats({ pendingOutboxCount: conn.pendingOutboxCount + 1 });
        } catch {
          // Local outbox enqueue best-effort
        }
      } else if (isCapacitorEnvironment() && isMutation && !url.includes('/auth/') && !url.startsWith('/system/')) {
        try {
          const parsedBody =
            typeof err?.config?.data === 'string'
              ? JSON.parse(err.config.data)
              : err?.config?.data;
          const idempotencyKey =
            err?.config?.headers?.['Idempotency-Key'] ||
            err?.config?.headers?.['idempotency-key'] ||
            undefined;
          let orgId = 'unknown';
          try {
            const tenantRaw = localStorage.getItem('tenant');
            if (tenantRaw) orgId = String(JSON.parse(tenantRaw)?.id || 'unknown');
          } catch {}
          const branchId = localStorage.getItem('selected_branch_id') || 'default';
          const deviceInfo = await getAndroidDeviceInfo().catch(() => null);
          const terminalId = deviceInfo?.deviceId || 'android-terminal';
          const entityType = url.includes('/payments') ? 'payment' : url.includes('/tables') ? 'table' : 'order';
          const entityId = String(parsedBody?.id || parsedBody?.order_id || `${entityType}-${Date.now()}`);
          await enqueueOutboxInTransaction({
            organizationId: orgId,
            branchId,
            terminalId,
            eventType: `${entityType}.mutation`,
            entityType,
            entityId,
            method: method.toUpperCase(),
            path: url,
            payload: parsedBody ?? {},
            ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : {}),
          });
          await refreshAndroidOutboxStats();
        } catch {
          // Android SQLite outbox enqueue best-effort
        }
      }
    }
    return handleAuthError(err, false);
  }
);
cloudApi.interceptors.response.use(
  (response) => {
    if (isCapacitorEnvironment()) {
      void cacheOnlineResponseToAndroidDb(response.config?.url, response.data);
    }
    return response;
  },
  async (err) => {
    const isNetworkError =
      typeof window !== 'undefined' &&
      (!err?.response || err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED');
    if (isNetworkError && isCapacitorEnvironment() && err?.config) {
      useConnectionModeStore.getState().setOnline(false);
      const offlineRes = await routeOfflineAndroidRequest(err.config).catch(() => null);
      if (offlineRes) return offlineRes;
    }
    return handleAuthError(err, true);
  },
);

export default api;

// ── Shared Operational API Helpers ──────────────────────────────────────────

export interface SharedOrderFilter {
  status?: string;
  kitchen_status?: string;
  payment_status?: string;
  table_id?: string;
  limit?: number;
  offset?: number;
}

function getSharedClient() {
  return isCloudApiActive() ? cloudApi : api;
}

export async function fetchSharedOrders(branchId: string, filters: SharedOrderFilter = {}) {
  const params = new URLSearchParams({ branch_id: branchId });
  if (filters.status) params.set('status', filters.status);
  if (filters.kitchen_status) params.set('kitchen_status', filters.kitchen_status);
  if (filters.payment_status) params.set('payment_status', filters.payment_status);
  if (filters.table_id) params.set('table_id', filters.table_id);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.offset) params.set('offset', String(filters.offset));

  const res = await getSharedClient().get(`/orders?${params.toString()}`);
  return res.data;
}

export async function fetchSharedOrder(orderId: string) {
  const res = await getSharedClient().get(`/orders/${orderId}`);
  return res.data;
}

export async function createSharedOrder(payload: any) {
  const res = await getSharedClient().post('/orders', payload);
  return res.data;
}

export async function addSharedOrderItems(orderId: string, items: any[], expectedVersion?: number) {
  const res = await getSharedClient().post(`/orders/${orderId}/items`, { items, expected_version: expectedVersion });
  return res.data;
}

export async function updateSharedOrderStatus(orderId: string, status: string, cancellationReason?: string, expectedVersion?: number) {
  const res = await getSharedClient().patch(`/orders/${orderId}/status`, {
    status,
    cancellation_reason: cancellationReason,
    expected_version: expectedVersion,
  });
  return res.data;
}

/**
 * @deprecated Direct payment status mutation is disabled to prevent financial ledger bypass.
 * Use recordCustomerPayment() to record an auditable payment transaction instead.
 */
export async function updateSharedOrderPayment(_orderId: string, _paymentStatus: string, _paymentMethod?: string): Promise<never> {
  throw new Error('updateSharedOrderPayment is deprecated: use recordCustomerPayment() to record an auditable payment transaction.');
}

export async function fetchSharedTables(branchId: string) {
  const res = await getSharedClient().get(`/tables?branch_id=${encodeURIComponent(branchId)}`);
  return res.data;
}

export async function updateSharedTableStatus(tableId: string, status: string, currentOrderId?: string | null) {
  const res = await getSharedClient().patch(`/tables/${tableId}/status`, {
    status,
    current_order_id: currentOrderId,
  });
  return res.data;
}

export async function fetchKitchenTickets(branchId: string, station?: string, status?: string) {
  const params = new URLSearchParams({ branch_id: branchId });
  if (station) params.set('station', station);
  if (status) params.set('status', status);

  const res = await getSharedClient().get(`/kitchen/tickets?${params.toString()}`);
  return res.data;
}

export async function bumpKitchenTicket(ticketId: string, status: string) {
  const res = await getSharedClient().patch(`/kitchen/tickets/${ticketId}/status`, { status });
  return res.data;
}

export async function recordCustomerPayment(
  orderId: string,
  payload: {
    amount: number;
    payment_method: string;
    external_reference_id?: string | null;
    idempotency_key?: string;
    terminal_id?: string;
    metadata?: any;
  }
) {
  const headers: Record<string, string> = {};
  if (payload.idempotency_key) {
    headers['Idempotency-Key'] = payload.idempotency_key;
  }
  const res = await getSharedClient().post(`/orders/${orderId}/payments`, payload, { headers });
  return res.data;
}

export async function fetchOrderPayments(orderId: string) {
  const res = await getSharedClient().get(`/orders/${orderId}/payments`);
  return res.data;
}

export async function refundCustomerPayment(
  orderId: string,
  paymentId: string,
  payload: { amount?: number; reason: string }
) {
  const res = await getSharedClient().post(`/orders/${orderId}/payments/${paymentId}/refund`, payload);
  return res.data;
}

/**
 * Lightweight, visibility-aware polling controller for real-time operational views.
 * Bounded intervals, pauses when backgrounded, exponential backoff on network failures.
 */
export function createPollingController(
  callback: () => Promise<void>,
  intervalMs: number = 10000
): { start: () => void; stop: () => void } {
  let timer: any = null;
  let isRunning = false;
  let consecutiveErrors = 0;

  const run = async () => {
    if (!isRunning) return;
    if (typeof document !== 'undefined' && document.hidden) {
      // Slow down polling to 60s when browser tab is inactive/minimized
      timer = setTimeout(run, 60000);
      return;
    }

    try {
      await callback();
      consecutiveErrors = 0;
    } catch {
      consecutiveErrors = Math.min(consecutiveErrors + 1, 5);
    }

    if (isRunning) {
      // Exponential backoff up to 60s
      const delay = consecutiveErrors > 0
        ? Math.min(intervalMs * Math.pow(1.5, consecutiveErrors), 60000)
        : intervalMs;
      timer = setTimeout(run, delay);
    }
  };

  return {
    start: () => {
      if (isRunning) return;
      isRunning = true;
      run();
    },
    stop: () => {
      isRunning = false;
      if (timer) clearTimeout(timer);
    },
  };
}
