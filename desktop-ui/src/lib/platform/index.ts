import { isCapacitorEnvironment, isElectronEnvironment } from '@/lib/api';
import { getAndroidHardwareCapabilities } from './android-bridge';
import { synchronizeAndroidOutbox } from './android-sync';
import type { HardwareCapabilities, PosPlatform, PosPlatformType, SyncResult } from './types';

export * from './types';
export * from './android-bridge';
export * from './android-db';
export * from './android-sync';
export * from './android-offline-router';

export function detectPlatformType(): PosPlatformType {
  if (isElectronEnvironment()) return 'electron';
  if (isCapacitorEnvironment()) return 'android';
  return 'web';
}

export function getPosPlatform(): PosPlatform {
  const platform = detectPlatformType();

  return {
    getPlatform: () => platform,
    getHardwareCapabilities: async (): Promise<HardwareCapabilities> => {
      if (platform === 'android') {
        return getAndroidHardwareCapabilities();
      }
      return {
        camera: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices),
        bluetooth: false,
        bluetoothPermissionGranted: false,
        usbHost: platform === 'electron',
        networkPrinter: platform === 'electron',
        sqlite: platform === 'electron',
        secureStorage: platform === 'electron',
      };
    },
    synchronize: async (): Promise<SyncResult> => {
      if (platform === 'android') {
        return synchronizeAndroidOutbox();
      }
      return {
        success: true,
        transport: 'cloud',
        processedCount: 0,
        failedCount: 0,
      };
    },
  };
}
