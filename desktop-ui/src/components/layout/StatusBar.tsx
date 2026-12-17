'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Server, HardDrive, Clock, AlertCircle, CheckCircle, Cloud, WifiOff, RefreshCw, AlertTriangle, Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import api, { isCapacitorEnvironment, isElectronEnvironment } from '@/lib/api';
import { exportOfflineOrdersCsv, refreshAndroidOutboxStats, synchronizeAndroidOutbox } from '@/lib/platform';
import { useConnectionModeStore, checkCloudReachable, TWO_HOUR_SYNC_MS, CLOUD_RECOVERY_PROBE_MS } from '@/store/connection-mode';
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
  const { mode, isOnline, syncing, syncState, pendingOutboxCount, failedOutboxCount, lastSyncAt, lastSyncError, setMode, setOnline, setSyncing, setSyncStats } = useConnectionModeStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  const refreshSyncStatus = useCallback(async () => {
    if (isCapacitorEnvironment()) {
      await refreshAndroidOutboxStats();
      return;
    }
    if (!isElectronEnvironment()) return;
    try {
      const { data } = await api.get('/system/sync-status');
      setSyncStats({
        pendingOutboxCount: Number(data?.pendingCount || 0),
        failedOutboxCount: Number(data?.failedCount || 0),
        lastSyncAt: data?.lastSyncAt ?? null,
        lastSyncError: data?.lastError ?? null,
      });
    } catch {
      // Ignore status fetch failure
    }
  }, [setSyncStats]);

  const runCloudSync = useCallback(async () => {
    if (syncing) return;
    if (isCapacitorEnvironment()) {
      await synchronizeAndroidOutbox();
      return;
    }
    const reachable = await checkCloudReachable();
    setOnline(reachable);
    if (!reachable) {
      if (isElectronEnvironment() && useConnectionModeStore.getState().mode === 'cloud') {
        setMode('local', false);
      }
      return;
    }
    if (!isElectronEnvironment()) {
      setSyncStats({
        pendingOutboxCount: 0,
        failedOutboxCount: 0,
        lastSyncAt: new Date().toISOString(),
        lastSyncError: null,
      });
      if (useConnectionModeStore.getState().mode === 'local') {
        setMode('cloud', false);
      }
      return;
    }
    setSyncing(true);
    try {
      const { data } = await api.post('/system/sync-now');
      setSyncStats({
        pendingOutboxCount: Number(data?.pendingCount || 0),
        failedOutboxCount: Number(data?.failedCount || 0),
        lastSyncAt: data?.lastSyncAt || new Date().toISOString(),
        lastSyncError: data?.lastError ?? null,
      });
      if (useConnectionModeStore.getState().mode === 'local') {
        setMode('cloud', false);
      }
    } catch {
      // Keep local data queued until next sync or manual retry
    } finally {
      setSyncing(false);
    }
  }, [syncing, setOnline, setMode, setSyncing, setSyncStats]);

  const toggleOfflineMode = useCallback(() => {
    const state = useConnectionModeStore.getState();
    const currentlyOffline = !state.isOnline || state.mode === 'local' || state.manualOffline;
    if (currentlyOffline) {
      setMode('cloud', false);
      setOnline(true);
      void runCloudSync();
    } else {
      setMode('local', true);
      setOnline(false);
    }
  }, [setMode, setOnline, runCloudSync]);

  useEffect(() => {
    void refreshSyncStatus();
    const conn = useConnectionModeStore.getState();
    if (!conn.manualOffline && (conn.mode === 'local' || conn.pendingOutboxCount > 0)) {
      void runCloudSync();
    }
    const onOnline = () => {
      if (!useConnectionModeStore.getState().manualOffline) {
        void runCloudSync();
      }
    };
    const onOffline = () => {
      setOnline(false);
      if (isElectronEnvironment() && useConnectionModeStore.getState().mode === 'cloud') {
        setMode('local', false);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Guaranteed 2-hour sync cycle + 30s automatic recovery probe when offline
    const twoHourTimer = setInterval(() => {
      if (!useConnectionModeStore.getState().manualOffline) {
        void runCloudSync();
      }
    }, TWO_HOUR_SYNC_MS);
    const recoveryTimer = setInterval(() => {
      const state = useConnectionModeStore.getState();
      if (!state.manualOffline && (!state.isOnline || state.mode === 'local' || state.pendingOutboxCount > 0)) {
        void runCloudSync();
      }
    }, CLOUD_RECOVERY_PROBE_MS);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(twoHourTimer);
      clearInterval(recoveryTimer);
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
  const isOfflineCapable = mounted && (hasElectronStatus || isCapacitorEnvironment());
  const displayMode = mounted ? mode : 'cloud';
  const displayOnline = mounted ? isOnline : true;
  const displaySyncState = mounted ? syncState : 'online';
  const displayPendingCount = mounted ? pendingOutboxCount : 0;
  const displayFailedCount = mounted ? failedOutboxCount : 0;
  const displayLastSyncAt = mounted ? lastSyncAt : null;
  const displayLastSyncError = mounted ? lastSyncError : null;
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
      className={`${displaySyncState === 'online' ? 'hidden md:flex' : 'flex'} h-8 shrink-0 items-center gap-3 border-t border-border/70 bg-background/95 px-3 text-[11px] text-muted-foreground shadow-[0_-1px_5px_rgba(15,23,42,0.035)] backdrop-blur supports-[backdrop-filter]:bg-background/85`}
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
        onClick={toggleOfflineMode}
        title={
          displaySyncState === 'syncing'
            ? `Uploading ${displayPendingCount} pending transaction(s) to Cloud`
            : displaySyncState === 'sync_error'
              ? `Sync error (${displayFailedCount} failed): ${displayLastSyncError || 'Will retry automatically'} (Click to switch offline)`
              : displaySyncState === 'offline'
                ? 'Offline — Click to switch Online'
                : `Connected — Click to switch Offline${displayLastSyncAt ? ` (Last: ${displayLastSyncAt})` : ''}`
        }
        className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium ring-1 ring-inset transition-colors cursor-pointer hover:opacity-85 ${
          displaySyncState === 'sync_error'
            ? 'bg-red-50 text-red-700 ring-red-200/80 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-800'
            : displaySyncState === 'offline'
              ? 'bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800'
              : 'bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-800'
        }`}
      >
        {displaySyncState === 'sync_error' ? (
          <AlertTriangle size={12} />
        ) : displaySyncState === 'offline' ? (
          <WifiOff size={12} />
        ) : (
          <Cloud size={12} />
        )}
        <span>
          {displaySyncState === 'syncing'
            ? `Syncing${displayPendingCount > 0 ? ` (${displayPendingCount})` : '...'}`
            : displaySyncState === 'sync_error'
              ? `Sync Error (${displayFailedCount})`
              : displaySyncState === 'offline'
                ? (displayMode === 'local' || !displayOnline ? 'Offline' : 'Disconnected')
                : 'Connected'}
          {displaySyncState !== 'syncing' && displayPendingCount > 0 ? ` • ${displayPendingCount} pending` : ''}
        </span>
      </button>

      <button
        type="button"
        onClick={() => { void runCloudSync(); }}
        disabled={syncing}
        title={displayLastSyncAt ? `Sync with Cloud now (Last: ${displayLastSyncAt})` : 'Sync with Cloud now'}
        className="inline-flex h-6 items-center gap-1 rounded-full px-2 font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw size={11} className={syncing ? 'animate-spin' : ''} />
        <span className="hidden sm:inline">{syncing ? 'Syncing...' : displaySyncState === 'sync_error' ? 'Retry Sync' : 'Sync'}</span>
      </button>

      {mounted && isCapacitorEnvironment() && (
        <button
          type="button"
          onClick={async () => {
            try {
              let orgId = 'offline-stall';
              try {
                const raw = localStorage.getItem('tenant');
                if (raw) orgId = String(JSON.parse(raw)?.id || 'offline-stall');
              } catch {}
              const branchId = localStorage.getItem('selected_branch_id') || 'default';
              const csv = await exportOfflineOrdersCsv(orgId, branchId);
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `order-it-up-offline-${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            } catch {}
          }}
          title="Export offline orders as CSV"
          className="inline-flex h-6 items-center gap-1 rounded-full px-2 font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Download size={11} />
          <span className="hidden sm:inline">Export CSV</span>
        </button>
      )}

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
