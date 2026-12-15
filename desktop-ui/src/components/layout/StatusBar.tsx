'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Server, HardDrive, Clock, AlertCircle, CheckCircle, Cloud, WifiOff, RefreshCw } from 'lucide-react';
import { useTranslations } from 'use-intl';
import api, { isElectronEnvironment } from '@/lib/api';
import { useConnectionModeStore, checkCloudReachable, TWO_HOUR_SYNC_MS } from '@/store/connection-mode';
import UpdateBadge from './UpdateBadge';

interface StatusInfo {
  server: string;
  memory: { heapUsed: number; heapTotal: number; rss: number };
  uptime: number;
  port: number;
}

export default function StatusBar({ showUpdateBadge = true }: { showUpdateBadge?: boolean }) {
  const tNav = useTranslations('nav');
  const tCommon = useTranslations('common');
  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const inFlightRef = useRef(false);
  const { mode, manualOffline, isOnline, syncing, pendingOutboxCount, lastSyncAt, setMode, setOnline, setSyncing, setSyncStats } = useConnectionModeStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  const refreshSyncStatus = useCallback(async () => {
    if (!isElectronEnvironment()) return;
    try {
      const { data } = await api.get('/system/sync-status');
      setSyncStats({
        pendingOutboxCount: Number(data?.pendingCount || 0),
        lastSyncAt: data?.lastSyncAt ?? null,
      });
    } catch {
      // Ignore status fetch failure
    }
  }, [setSyncStats]);

  const runCloudSync = useCallback(async () => {
    if (syncing) return;
    const reachable = await checkCloudReachable();
    setOnline(reachable);
    if (!reachable) {
      if (useConnectionModeStore.getState().mode === 'cloud') {
        setMode('local', false);
      }
      return;
    }
    if (!isElectronEnvironment()) {
      setSyncStats({
        pendingOutboxCount: 0,
        lastSyncAt: new Date().toISOString(),
      });
      if (!useConnectionModeStore.getState().manualOffline && useConnectionModeStore.getState().mode === 'local') {
        setMode('cloud', false);
      }
      return;
    }
    setSyncing(true);
    try {
      const { data } = await api.post('/system/sync-now');
      setSyncStats({
        pendingOutboxCount: Number(data?.pendingCount || 0),
        lastSyncAt: data?.lastSyncAt || new Date().toISOString(),
      });
      if (!useConnectionModeStore.getState().manualOffline && useConnectionModeStore.getState().mode === 'local') {
        setMode('cloud', false);
      }
    } catch {
      // Keep local data queued until next 2h sync or manual retry
    } finally {
      setSyncing(false);
    }
  }, [syncing, setOnline, setMode, setSyncing, setSyncStats]);

  useEffect(() => {
    void refreshSyncStatus();
    const conn = useConnectionModeStore.getState();
    if (!conn.manualOffline && conn.mode === 'local') {
      void runCloudSync();
    }
    const onOnline = () => { void runCloudSync(); };
    const onOffline = () => {
      setOnline(false);
      if (useConnectionModeStore.getState().mode === 'cloud') {
        setMode('local', false);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Guaranteed 2-hour sync cycle regardless of Cloud or Offline (Local) mode
    const twoHourTimer = setInterval(() => { void runCloudSync(); }, TWO_HOUR_SYNC_MS);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(twoHourTimer);
    };
  }, [refreshSyncStatus, runCloudSync, setOnline, setMode]);

  useEffect(() => {
    async function fetchStatus() {
      if (typeof window === 'undefined' || !window.electronAPI?.getStatus) return;
      if (inFlightRef.current) return;
      inFlightRef.current = true;

      try {
        const data = await window.electronAPI.getStatus();
        setStatus(data);
        setError(null);
      } catch {
        setError(tNav('statusError'));
      } finally {
        inFlightRef.current = false;
      }
    }

    fetchStatus();
    intervalRef.current = setInterval(fetchStatus, 10000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function formatUptime(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) return tCommon('timeHoursMinutes', { h: hours, m: minutes });
    return tCommon('timeMinutes', { m: minutes });
  }

  const hasElectronStatus = mounted && typeof window !== 'undefined' && Boolean(window.electronAPI?.getStatus);
  const displayMode = mounted ? mode : 'cloud';
  const displayOnline = mounted ? isOnline : true;
  const displayManualOffline = mounted ? manualOffline : false;
  const displayPendingCount = mounted ? pendingOutboxCount : 0;
  const displayLastSyncAt = mounted ? lastSyncAt : null;
  const isRunning = status?.server === 'running';
  const isPending = !status && !error;

  const serverStatusDisplay = status?.server
    ? (status.server === 'running' ? tNav('serverStatusRunning')
       : status.server === 'stopped' ? tNav('serverStatusStopped')
       : status.server === 'starting' ? tNav('serverStatusStarting')
       : status.server)
    : tNav('serverUnknown');

  return (
    <footer
      role="status"
      aria-live="polite"
      className="flex h-8 shrink-0 items-center gap-3 border-t border-border/70 bg-background/95 px-3 text-[11px] text-muted-foreground shadow-[0_-1px_5px_rgba(15,23,42,0.035)] backdrop-blur supports-[backdrop-filter]:bg-background/85"
    >
      {hasElectronStatus && (
        <div
          className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium ring-1 ring-inset ${
            isRunning
              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800'
              : isPending
                ? 'bg-muted text-muted-foreground ring-border/70'
                : 'bg-red-50 text-red-700 ring-red-200/80 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-800'
          }`}
        >
          {isRunning ? (
            <CheckCircle size={13} />
          ) : (
            <AlertCircle size={13} />
          )}
          <span>{tNav('serverLabel')}{serverStatusDisplay}</span>
        </div>
      )}

      {error && (
        <span className="hidden text-red-600 sm:inline">{error}</span>
      )}

      <button
        type="button"
        onClick={() => {
          if (mode === 'cloud') {
            setMode('local', true);
          } else {
            setMode('cloud', false);
            void runCloudSync();
          }
        }}
        title={
          displayMode === 'cloud'
            ? 'Connected to Cloud DB. Click to switch to Offline (Local) mode. Auto-syncs every 2h.'
            : displayManualOffline
              ? 'Manual Offline (Local) mode. Click to switch back to Cloud. Auto-syncs every 2h.'
              : 'Auto Offline (Local) mode. Click to retry Cloud connection.'
        }
        className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium ring-1 ring-inset transition-colors ${
          displayMode === 'cloud' && displayOnline
            ? 'bg-sky-50 text-sky-700 ring-sky-200/80 hover:bg-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-800'
            : 'bg-amber-50 text-amber-700 ring-amber-200/80 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800'
        }`}
      >
        {displayMode === 'cloud' && displayOnline ? <Cloud size={12} /> : <WifiOff size={12} />}
        <span>
          {displayMode === 'cloud' && displayOnline ? 'Cloud' : 'Offline (Local)'}
          {displayPendingCount > 0 ? ` • ${displayPendingCount} pending` : ''}
        </span>
      </button>

      <button
        type="button"
        onClick={() => { void runCloudSync(); }}
        disabled={syncing}
        title={displayLastSyncAt ? `Sync with Cloud now (Last: ${displayLastSyncAt})` : 'Sync with Cloud now (Auto every 2h)'}
        className="inline-flex h-6 items-center gap-1 rounded-full px-2 font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw size={11} className={syncing ? 'animate-spin' : ''} />
        <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Sync'}</span>
      </button>

      <div className="ms-auto flex h-full items-center divide-x divide-border/70">
        <div className="hidden items-center gap-1 px-3 text-[10px] text-muted-foreground font-medium lg:flex">
          <span>By</span>
          <span className="font-semibold text-foreground/90">IndentDev</span>
        </div>

        {hasElectronStatus && (
          <>
            <div className="flex items-center gap-1.5 px-3" title={tNav('portLabel')}>
              <Server size={13} className="text-muted-foreground/70" />
              <span className="hidden text-muted-foreground lg:inline">{tNav('portLabel')}</span>
              <span className="font-medium tabular-nums text-foreground/70">{status?.port || '...'}</span>
            </div>

            <div className="hidden items-center gap-1.5 px-3 md:flex" title={tNav('heapLabel').trim()}>
              <HardDrive size={13} className="text-muted-foreground/70" />
              <span className="hidden text-muted-foreground xl:inline">{tNav('heapLabel')}</span>
              <span className="font-medium tabular-nums text-foreground/70">
                {status?.memory.heapUsed || 0} / {status?.memory.heapTotal || 0} MB
              </span>
            </div>

            <div className="hidden items-center gap-1.5 px-3 sm:flex" title={tNav('uptimeLabel').trim()}>
              <Clock size={13} className="text-muted-foreground/70" />
              <span className="hidden text-muted-foreground xl:inline">{tNav('uptimeLabel')}</span>
              <span className="font-medium tabular-nums text-foreground/70">
                {status ? formatUptime(status.uptime) : '...'}
              </span>
            </div>
          </>
        )}

        {showUpdateBadge && <UpdateBadge />}
      </div>
    </footer>
  );
}
