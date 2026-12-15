'use client';

import { useEffect } from 'react';
import { isCapacitorEnvironment } from '@/lib/api';
import {
  ensureAndroidDbReady,
  getCapacitorAppPlugin,
  getCapacitorNetworkPlugin,
  refreshAndroidOutboxStats,
  synchronizeAndroidOutbox,
} from '@/lib/platform';
import { useConnectionModeStore } from '@/store/connection-mode';

export default function CapacitorShellBridge() {
  useEffect(() => {
    if (!isCapacitorEnvironment()) return;

    let active = true;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    void ensureAndroidDbReady().then(async (ready) => {
      if (!active || !ready) return;
      await refreshAndroidOutboxStats();
      await synchronizeAndroidOutbox();
    });

    const appPlugin = getCapacitorAppPlugin();
    if (appPlugin) {
      appPlugin
        .addListener('backButton', ({ canGoBack }) => {
          const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
          const isRootOrLogin = pathname === '/' || pathname === '/auth/login';
          if (canGoBack && !isRootOrLogin && window.history.length > 1) {
            window.history.back();
          } else {
            void appPlugin.minimizeApp();
          }
        })
        .then((h) => {
          if (active) handles.push(h);
          else void h.remove();
        })
        .catch(() => {});

      appPlugin
        .addListener('appStateChange', ({ isActive }) => {
          if (isActive && active) {
            void synchronizeAndroidOutbox();
          }
        })
        .then((h) => {
          if (active) handles.push(h);
          else void h.remove();
        })
        .catch(() => {});
    }

    const networkPlugin = getCapacitorNetworkPlugin();
    if (networkPlugin) {
      networkPlugin
        .addListener('networkStatusChange', (status) => {
          if (!active) return;
          if (status.connected) {
            void synchronizeAndroidOutbox();
          } else {
            useConnectionModeStore.getState().setOnline(false);
          }
        })
        .then((h) => {
          if (active) handles.push(h);
          else void h.remove();
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      for (const h of handles) {
        void h.remove().catch(() => {});
      }
    };
  }, []);

  return null;
}
