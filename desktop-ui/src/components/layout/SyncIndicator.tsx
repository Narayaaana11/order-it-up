'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CloudOff, RefreshCw, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useConnectionModeStore } from '@/store/connection-mode';
import { SyncOutboxModal } from '@/components/pos/SyncOutboxModal';

export default function SyncIndicator() {
  const { isOnline, syncState, pendingOutboxCount, failedOutboxCount } = useConnectionModeStore();
  const [browserOnline, setBrowserOnline] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const initial = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setBrowserOnline(initial);
    useConnectionModeStore.getState().setOnline(initial);

    const handleOnline = () => {
      setBrowserOnline(true);
      useConnectionModeStore.getState().setOnline(true);
    };
    const handleOffline = () => {
      setBrowserOnline(false);
      useConnectionModeStore.getState().setOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const effectivelyOffline = !browserOnline || !isOnline || syncState === 'offline';
  const hasOutboxWork = pendingOutboxCount > 0 || failedOutboxCount > 0;

  if (!effectivelyOffline && syncState === 'online' && !hasOutboxWork) {
    return null;
  }

  const label = effectivelyOffline
    ? pendingOutboxCount > 0
      ? `Offline (${pendingOutboxCount} queued)`
      : 'Offline'
    : syncState === 'syncing'
      ? `Syncing (${pendingOutboxCount})`
      : failedOutboxCount > 0
        ? `Sync Error (${failedOutboxCount})`
        : `Pending (${pendingOutboxCount})`;

  const toneClass = effectivelyOffline
    ? 'bg-destructive/10 text-destructive border-destructive/20'
    : failedOutboxCount > 0
      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
      : 'bg-primary/10 text-primary border-primary/20';

  const Icon = effectivelyOffline
    ? WifiOff
    : failedOutboxCount > 0
      ? AlertTriangle
      : syncState === 'syncing'
        ? RefreshCw
        : CloudOff;

  return (
    <>
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        data-testid="sync-indicator"
        className={cn(
          'flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border shadow-sm transition-colors cursor-pointer',
          toneClass,
        )}
        title={
          effectivelyOffline
            ? 'Offline mode. Orders are saved locally and will sync when reconnected.'
            : 'Click to inspect cloud sync outbox.'
        }
      >
        <Icon className={cn('size-3.5', syncState === 'syncing' && 'animate-spin')} />
        <span>{label}</span>
      </button>
      <SyncOutboxModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
