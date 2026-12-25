import { create } from 'zustand';
import { getCloudApiUrl } from '@/lib/urls';

export type DesktopConnectionMode = 'cloud' | 'local';
export type ConnectivitySyncState = 'online' | 'syncing' | 'offline' | 'sync_error';

const LAST_SYNC_KEY = 'oiu_last_cloud_sync_at';
export const TWO_HOUR_SYNC_MS = 2 * 60 * 60 * 1000;
export const CLOUD_RECOVERY_PROBE_MS = 30_000;

interface ConnectionModeState {
  mode: DesktopConnectionMode;
  manualOffline: boolean;
  isOnline: boolean;
  syncing: boolean;
  syncState: ConnectivitySyncState;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  pendingOutboxCount: number;
  failedOutboxCount: number;
  setMode: (mode: DesktopConnectionMode, manual?: boolean) => void;
  setOnline: (online: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setSyncStats: (stats: {
    pendingOutboxCount?: number;
    failedOutboxCount?: number;
    lastSyncAt?: string | null;
    lastSyncError?: string | null;
  }) => void;
}

function deriveSyncState(
  isOnline: boolean,
  mode: DesktopConnectionMode,
  syncing: boolean,
  failedOutboxCount: number,
): ConnectivitySyncState {
  if (syncing) return 'syncing';
  if (!isOnline || mode === 'local') return 'offline';
  if (failedOutboxCount > 0) return 'sync_error';
  return 'online';
}

function readStoredString(key: string): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(key);
}

function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function resolveInitialConnectionMode(): DesktopConnectionMode {
  if (typeof window === 'undefined') return 'cloud';
  const savedConnMode = localStorage.getItem('oiu_connection_mode');
  if (savedConnMode === 'local' || savedConnMode === 'cloud') return savedConnMode;
  const savedAuthMode = localStorage.getItem('oiu_auth_mode');
  if (savedAuthMode === 'cloud') return 'cloud';
  if (savedAuthMode === 'local' || savedAuthMode === 'offline_stall') return 'local';
  if (isCapacitorNative()) return 'cloud';
  const { hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local') || protocol === 'http:') {
    return 'local';
  }
  return 'cloud';
}

export const useConnectionModeStore = create<ConnectionModeState>((set) => ({
  mode: resolveInitialConnectionMode(),
  manualOffline: false,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  syncing: false,
  syncState: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
  lastSyncAt: readStoredString(LAST_SYNC_KEY),
  lastSyncError: null,
  pendingOutboxCount: 0,
  failedOutboxCount: 0,

  setMode: (mode, manual = false) => {
    if (typeof window !== 'undefined') {
      try { localStorage.setItem('oiu_connection_mode', mode); } catch {}
    }
    set((prev) => ({
      mode,
      manualOffline: manual,
      syncState: deriveSyncState(prev.isOnline, mode, prev.syncing, prev.failedOutboxCount),
    }));
  },

  setOnline: (isOnline) =>
    set((prev) => ({
      isOnline,
      syncState: deriveSyncState(isOnline, prev.mode, prev.syncing, prev.failedOutboxCount),
    })),

  setSyncing: (syncing) =>
    set((prev) => ({
      syncing,
      syncState: deriveSyncState(prev.isOnline, prev.mode, syncing, prev.failedOutboxCount),
    })),

  setSyncStats: ({ pendingOutboxCount, failedOutboxCount, lastSyncAt, lastSyncError }) =>
    set((prev) => {
      if (typeof window !== 'undefined' && lastSyncAt !== undefined) {
        if (lastSyncAt) localStorage.setItem(LAST_SYNC_KEY, lastSyncAt);
      }
      const nextPending = pendingOutboxCount ?? prev.pendingOutboxCount;
      const nextFailed = failedOutboxCount ?? prev.failedOutboxCount;
      const nextError = lastSyncError !== undefined ? lastSyncError : prev.lastSyncError;
      return {
        pendingOutboxCount: nextPending,
        failedOutboxCount: nextFailed,
        lastSyncAt: lastSyncAt !== undefined ? lastSyncAt : prev.lastSyncAt,
        lastSyncError: nextError,
        syncState: deriveSyncState(prev.isOnline, prev.mode, prev.syncing, nextFailed),
      };
    }),
}));

export async function checkCloudReachable(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    const isLocalDevProxy =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      (window.location.port === '3001' ||
        (window.location.port === '3000' && process.env.NEXT_PUBLIC_OIU_USE_CLOUD_API === 'true'));
    const cloudBase = (isLocalDevProxy ? `${window.location.origin}/cloud-proxy` : getCloudApiUrl()).replace(/\/$/, '');
    const res = await fetch(`${cloudBase}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
