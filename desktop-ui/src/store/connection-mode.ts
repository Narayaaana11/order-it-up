import { create } from 'zustand';
import { getCloudApiUrl } from '@/lib/urls';

export type DesktopConnectionMode = 'cloud' | 'local';

const MODE_STORAGE_KEY = 'oiu_connection_mode';
const MANUAL_OFFLINE_KEY = 'oiu_manual_offline';
const LAST_SYNC_KEY = 'oiu_last_cloud_sync_at';
export const TWO_HOUR_SYNC_MS = 2 * 60 * 60 * 1000;

interface ConnectionModeState {
  mode: DesktopConnectionMode;
  manualOffline: boolean;
  isOnline: boolean;
  syncing: boolean;
  lastSyncAt: string | null;
  pendingOutboxCount: number;
  setMode: (mode: DesktopConnectionMode, manual?: boolean) => void;
  setOnline: (online: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setSyncStats: (stats: { pendingOutboxCount?: number; lastSyncAt?: string | null }) => void;
}

function readStoredMode(): DesktopConnectionMode {
  if (typeof window === 'undefined') return 'cloud';
  const stored = localStorage.getItem(MODE_STORAGE_KEY);
  if (stored === 'local' || stored === 'cloud') return stored;
  return localStorage.getItem('oiu_auth_mode') === 'local' ? 'local' : 'cloud';
}

function readStoredBool(key: string): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(key) === 'true';
}

function readStoredString(key: string): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(key);
}

export const useConnectionModeStore = create<ConnectionModeState>((set) => ({
  mode: readStoredMode(),
  manualOffline: readStoredBool(MANUAL_OFFLINE_KEY),
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  syncing: false,
  lastSyncAt: readStoredString(LAST_SYNC_KEY),
  pendingOutboxCount: 0,

  setMode: (mode, manual = false) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
      localStorage.setItem(MANUAL_OFFLINE_KEY, String(manual));
    }
    set({ mode, manualOffline: manual });
  },

  setOnline: (isOnline) => set({ isOnline }),

  setSyncing: (syncing) => set({ syncing }),

  setSyncStats: ({ pendingOutboxCount, lastSyncAt }) =>
    set((prev) => {
      if (typeof window !== 'undefined' && lastSyncAt !== undefined) {
        if (lastSyncAt) localStorage.setItem(LAST_SYNC_KEY, lastSyncAt);
      }
      return {
        pendingOutboxCount: pendingOutboxCount ?? prev.pendingOutboxCount,
        lastSyncAt: lastSyncAt !== undefined ? lastSyncAt : prev.lastSyncAt,
      };
    }),
}));

export async function checkCloudReachable(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    const cloudBase = getCloudApiUrl().replace(/\/$/, '');
    const res = await fetch(`${cloudBase}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
