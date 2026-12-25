import type { AndroidDeviceInfo, HardwareCapabilities } from './types';

interface SqliteStatement {
  sql: string;
  params?: unknown[];
}

interface OrderItUpNativePluginApi {
  getDeviceInfo(): Promise<AndroidDeviceInfo>;
  getHardwareCapabilities(): Promise<HardwareCapabilities>;
  requestHardwarePermissions(): Promise<HardwareCapabilities>;
  sqliteExec(opts: { sql: string; params?: unknown[] }): Promise<{ success: boolean }>;
  sqliteQuery<T = Record<string, unknown>>(opts: { sql: string; params?: unknown[] }): Promise<{ rows: T[] }>;
  sqliteTransaction(opts: { statements: SqliteStatement[] }): Promise<{ success: boolean; count: number }>;
  secureSet(opts: { key: string; value: string }): Promise<{ success: boolean }>;
  secureGet(opts: { key: string }): Promise<{ value: string | null }>;
  secureRemove(opts: { key: string }): Promise<{ success: boolean }>;
  printEscPosTcp(opts: { host: string; port?: number; data: string; timeoutMs?: number }): Promise<{ success: boolean }>;
  listBluetoothPrinters(): Promise<{ devices: Array<{ name: string; address: string }> }>;
  printEscPosBluetooth(opts: { address: string; data: string }): Promise<{ success: boolean }>;
  checkForAppUpdate(opts: { manifestUrl: string }): Promise<AndroidAppUpdateCheck>;
  downloadAndInstallUpdate(opts: { apkUrl: string; sha256?: string }): Promise<{ started: boolean; permissionRequired: boolean }>;
}

export interface AndroidAppUpdateCheck {
  updateAvailable: boolean;
  currentVersionCode: number;
  currentVersionName: string;
  latestVersionCode: number;
  latestVersionName: string;
  apkUrl: string;
  sha256?: string;
  releaseNotes?: string;
}

type ListenerHandle = { remove: () => Promise<void> };

interface CapacitorPluginsMap {
  OrderItUpNative?: OrderItUpNativePluginApi;
  App?: {
    addListener(event: 'backButton', cb: (data: { canGoBack: boolean }) => void): ListenerHandle | Promise<ListenerHandle>;
    addListener(event: 'appStateChange', cb: (state: { isActive: boolean }) => void): ListenerHandle | Promise<ListenerHandle>;
    minimizeApp(): Promise<void>;
  };
  Network?: {
    getStatus(): Promise<{ connected: boolean; connectionType: string }>;
    addListener(
      event: 'networkStatusChange',
      cb: (status: { connected: boolean; connectionType: string }) => void,
    ): ListenerHandle | Promise<ListenerHandle>;
  };
  StatusBar?: {
    setBackgroundColor(opts: { color: string }): Promise<void>;
    setStyle(opts: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }): Promise<void>;
  };
  SplashScreen?: {
    hide(): Promise<void>;
  };
}

function getCapacitorPlugins(): CapacitorPluginsMap {
  if (typeof window === 'undefined') return {};
  return ((window as unknown as { Capacitor?: { Plugins?: CapacitorPluginsMap } }).Capacitor?.Plugins) || {};
}

export function getNativePlugin(): OrderItUpNativePluginApi | null {
  return getCapacitorPlugins().OrderItUpNative || null;
}

export function getCapacitorAppPlugin() {
  return getCapacitorPlugins().App || null;
}

export function getCapacitorNetworkPlugin() {
  return getCapacitorPlugins().Network || null;
}

export async function getAndroidDeviceInfo(): Promise<AndroidDeviceInfo | null> {
  const native = getNativePlugin();
  if (!native) return null;
  return native.getDeviceInfo();
}

export async function getAndroidHardwareCapabilities(): Promise<HardwareCapabilities> {
  const native = getNativePlugin();
  if (!native) {
    return {
      camera: false,
      bluetooth: false,
      bluetoothPermissionGranted: false,
      usbHost: false,
      networkPrinter: false,
      sqlite: false,
      secureStorage: false,
    };
  }
  return native.getHardwareCapabilities();
}

export async function secureStorageSet(key: string, value: string): Promise<void> {
  const native = getNativePlugin();
  if (native) {
    await native.secureSet({ key, value });
    return;
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(key, value);
  }
}

export async function secureStorageGet(key: string): Promise<string | null> {
  const native = getNativePlugin();
  if (native) {
    const res = await native.secureGet({ key });
    return res?.value ?? null;
  }
  if (typeof window !== 'undefined') {
    return localStorage.getItem(key);
  }
  return null;
}

export async function secureStorageRemove(key: string): Promise<void> {
  const native = getNativePlugin();
  if (native) {
    await native.secureRemove({ key });
    return;
  }
  if (typeof window !== 'undefined') {
    localStorage.removeItem(key);
  }
}

export const DEFAULT_ANDROID_UPDATE_MANIFEST_URL = 'https://orderitup.pages.dev/downloads/android-update.json';

export async function checkForAndroidUpdate(
  manifestUrl: string = DEFAULT_ANDROID_UPDATE_MANIFEST_URL,
): Promise<AndroidAppUpdateCheck | null> {
  const native = getNativePlugin();
  if (!native) return null;
  return native.checkForAppUpdate({ manifestUrl });
}

export async function downloadAndInstallAndroidUpdate(
  apkUrl: string,
  sha256?: string,
): Promise<{ started: boolean; permissionRequired: boolean } | null> {
  const native = getNativePlugin();
  if (!native) return null;
  return native.downloadAndInstallUpdate({ apkUrl, sha256 });
}
