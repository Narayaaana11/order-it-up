import { checkCloudReachable, useConnectionModeStore } from '@/store/connection-mode';
import { getCloudApiUrl } from '@/lib/urls';
import { secureStorageGet, secureStorageRemove, secureStorageSet } from './android-bridge';
import {
  getDueOutboxEvents,
  getOutboxStats,
  markOutboxDelivered,
  markOutboxFailed,
  pruneDeliveredOutbox,
} from './android-db';
import type { ActiveTransport, AndroidGatewayConfig, SyncResult } from './types';

const GATEWAY_CONFIG_KEY = 'oiu_lan_gateway_config';
let syncInFlight: Promise<SyncResult> | null = null;
let lastResolvedTransport: ActiveTransport = 'cloud';

export function getCachedLanGatewayUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(GATEWAY_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AndroidGatewayConfig>;
    return typeof parsed.gatewayUrl === 'string' && parsed.gatewayUrl.trim()
      ? parsed.gatewayUrl.trim().replace(/\/+$/, '')
      : null;
  } catch {
    return null;
  }
}

export async function getLanGatewayConfig(): Promise<AndroidGatewayConfig | null> {
  try {
    const raw = await secureStorageGet(GATEWAY_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AndroidGatewayConfig;
    if (!parsed.gatewayUrl) return null;
    if (typeof window !== 'undefined') {
      localStorage.setItem(GATEWAY_CONFIG_KEY, JSON.stringify({ gatewayUrl: parsed.gatewayUrl }));
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function setLanGatewayConfig(config: AndroidGatewayConfig | null): Promise<void> {
  if (!config) {
    await secureStorageRemove(GATEWAY_CONFIG_KEY);
    if (typeof window !== 'undefined') localStorage.removeItem(GATEWAY_CONFIG_KEY);
    return;
  }
  const normalized: AndroidGatewayConfig = {
    ...config,
    gatewayUrl: config.gatewayUrl.trim().replace(/\/+$/, ''),
  };
  await secureStorageSet(GATEWAY_CONFIG_KEY, JSON.stringify(normalized));
  if (typeof window !== 'undefined') {
    localStorage.setItem(GATEWAY_CONFIG_KEY, JSON.stringify({ gatewayUrl: normalized.gatewayUrl }));
  }
}

export async function checkLanGatewayReachable(): Promise<string | null> {
  const config = await getLanGatewayConfig();
  if (!config?.gatewayUrl) return null;
  try {
    const res = await fetch(`${config.gatewayUrl}/api/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) return config.gatewayUrl;
  } catch {
    // Gateway unreachable
  }
  return null;
}

export function getActiveAndroidTransport(): ActiveTransport {
  return lastResolvedTransport;
}

export function buildSyncTargetUrl(baseUrl: string, rawPath: string): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const apiPath = cleanPath.startsWith('/api/') ? cleanPath : `/api${cleanPath}`;
  return `${normalizedBase}${apiPath}`;
}

export async function resolveAndroidTransport(): Promise<{
  transport: ActiveTransport;
  baseUrl: string | null;
}> {
  const cloudOk = await checkCloudReachable();
  if (cloudOk) {
    lastResolvedTransport = 'cloud';
    return { transport: 'cloud', baseUrl: getCloudApiUrl().replace(/\/$/, '') };
  }

  const lanUrl = await checkLanGatewayReachable();
  if (lanUrl) {
    lastResolvedTransport = 'lan_gateway';
    return { transport: 'lan_gateway', baseUrl: lanUrl };
  }

  lastResolvedTransport = 'offline_sqlite';
  return { transport: 'offline_sqlite', baseUrl: null };
}

export async function refreshAndroidOutboxStats(): Promise<void> {
  const stats = await getOutboxStats();
  useConnectionModeStore.getState().setSyncStats({
    pendingOutboxCount: stats.pendingCount,
    failedOutboxCount: stats.failedCount + stats.conflictCount,
  });
}

export async function synchronizeAndroidOutbox(): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async (): Promise<SyncResult> => {
    const store = useConnectionModeStore.getState();
    const { transport, baseUrl } = await resolveAndroidTransport();

    if (transport === 'offline_sqlite' || !baseUrl) {
      store.setOnline(false);
      await refreshAndroidOutboxStats();
      return {
        success: false,
        transport: 'offline_sqlite',
        processedCount: 0,
        failedCount: 0,
        error: 'Cloud API is unreachable; operating in offline SQLite mode',
      };
    }

    store.setOnline(true);
    store.setSyncing(true);

    let processedCount = 0;
    let failedCount = 0;
    let lastError: string | null = null;

    try {
      const dueEvents = await getDueOutboxEvents(50);
      const lanConfig = transport === 'lan_gateway' ? await getLanGatewayConfig() : null;
      const token =
        (transport === 'lan_gateway' ? lanConfig?.terminalToken : null) ||
        (typeof window !== 'undefined'
          ? (localStorage.getItem('cloud_token') || localStorage.getItem('token') || '')
          : '');

      const deliveredIds: string[] = [];

      for (const evt of dueEvents) {
        try {
          const targetUrl = buildSyncTargetUrl(baseUrl, evt.path);
          const fetchOpts: RequestInit = {
            method: evt.method || 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
              'Idempotency-Key': evt.idempotency_key,
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: evt.method === 'GET' || evt.method === 'HEAD' ? undefined : evt.payload_json,
            signal: AbortSignal.timeout(8000),
          };
          let res: Response;
          try {
            res = await fetch(targetUrl, fetchOpts);
          } catch (transientErr) {
            await new Promise((r) => setTimeout(r, 400));
            res = await fetch(targetUrl, { ...fetchOpts, signal: AbortSignal.timeout(8000) }).catch(() => {
              throw transientErr;
            });
          }

          if (res.ok) {
            deliveredIds.push(evt.id);
            processedCount++;
          } else if (res.status === 409) {
            const text = await res.text().catch(() => '');
            let parsed: Record<string, unknown> | null = null;
            try { parsed = JSON.parse(text); } catch {}
            const lower = text.toLowerCase();
            const isIdempotentDuplicate =
              parsed?.duplicate === true ||
              parsed?.code === 'DUPLICATE_IDEMPOTENCY_KEY' ||
              lower.includes('already processed') ||
              (lower.includes('idempotency') && !lower.includes('different payload'));
            if (isIdempotentDuplicate) {
              deliveredIds.push(evt.id);
              processedCount++;
            } else {
              await markOutboxFailed(evt.id, evt.retry_count, `Conflict (HTTP 409): ${text}`, true);
              failedCount++;
              lastError = `Conflict on ${evt.entity_type} ${evt.entity_id}`;
            }
          } else if (res.status === 401 || res.status === 403) {
            const msg = `Authentication required (HTTP ${res.status})`;
            await markOutboxFailed(evt.id, evt.retry_count, msg, false);
            failedCount++;
            lastError = msg;
            break;
          } else if (res.status >= 400 && res.status < 500) {
            const errText = await res.text().catch(() => `HTTP ${res.status}`);
            const isPoisonPill = res.status === 422 || evt.retry_count >= 2;
            await markOutboxFailed(evt.id, evt.retry_count, errText, isPoisonPill);
            failedCount++;
            lastError = errText;
          } else {
            const errText = `Server error HTTP ${res.status}`;
            await markOutboxFailed(evt.id, evt.retry_count, errText, false);
            failedCount++;
            lastError = errText;
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Network error during outbox replay';
          await markOutboxFailed(evt.id, evt.retry_count, msg, false);
          failedCount++;
          lastError = msg;
        }
      }

      if (deliveredIds.length > 0) {
        await markOutboxDelivered(deliveredIds);
      }

      // Prune ONLY acknowledged (delivered) outbox events older than 7 days
      await pruneDeliveredOutbox(7);

      const stats = await getOutboxStats();
      store.setSyncStats({
        pendingOutboxCount: stats.pendingCount,
        failedOutboxCount: stats.failedCount + stats.conflictCount,
        lastSyncAt: new Date().toISOString(),
        lastSyncError: lastError,
      });

      return {
        success: failedCount === 0,
        transport,
        processedCount,
        failedCount,
        ...(lastError ? { error: lastError } : {}),
      };
    } finally {
      store.setSyncing(false);
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}
