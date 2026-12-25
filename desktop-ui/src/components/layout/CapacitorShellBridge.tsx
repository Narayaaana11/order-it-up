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
    const registerListener = (
      result: { remove: () => Promise<void> } | Promise<{ remove: () => Promise<void> }>,
    ) => {
      Promise.resolve(result)
        .then((h) => {
          if (active) handles.push(h);
          else void h.remove();
        })
        .catch(() => {});
    };

    void ensureAndroidDbReady().then(async (ready) => {
      if (!active || !ready) return;
      await refreshAndroidOutboxStats();
      const net = getCapacitorNetworkPlugin();
      if (net) {
        const status = await net.getStatus().catch(() => null);
        if (status && !status.connected) {
          useConnectionModeStore.getState().setOnline(false);
          return;
        }
      }
      await synchronizeAndroidOutbox();
    });

    const appPlugin = getCapacitorAppPlugin();
    if (appPlugin) {
      registerListener(
        appPlugin.addListener('backButton', ({ canGoBack }) => {
          const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
          const isRootOrLogin = pathname === '/' || pathname === '/auth/login';
          if (canGoBack && !isRootOrLogin && window.history.length > 1) {
            window.history.back();
          } else {
            void appPlugin.minimizeApp();
          }
        }),
      );

      registerListener(
        appPlugin.addListener('appStateChange', ({ isActive }) => {
          if (isActive && active) {
            void synchronizeAndroidOutbox();
          }
        }),
      );
    }

    const networkPlugin = getCapacitorNetworkPlugin();
    if (networkPlugin) {
      registerListener(
        networkPlugin.addListener('networkStatusChange', (status) => {
          if (!active) return;
          if (status.connected) {
            void synchronizeAndroidOutbox();
          } else {
            useConnectionModeStore.getState().setOnline(false);
          }
        }),
      );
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
