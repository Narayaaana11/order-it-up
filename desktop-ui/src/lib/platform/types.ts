export type PosPlatformType = 'electron' | 'android' | 'web';

export type ActiveTransport = 'cloud' | 'lan_gateway' | 'offline_sqlite';

export interface HardwareCapabilities {
  camera: boolean;
  bluetooth: boolean;
  bluetoothPermissionGranted: boolean;
  usbHost: boolean;
  networkPrinter: boolean;
  sqlite: boolean;
  secureStorage: boolean;
}

export interface AndroidDeviceInfo {
  deviceId: string;
  model: string;
  manufacturer: string;
  sdkInt: number;
  appVersion: string;
}

export interface AndroidGatewayConfig {
  gatewayUrl: string;
  terminalId?: string;
  terminalToken?: string;
  pairedAt: string;
}

export interface OutboxEventRecord {
  id: string;
  organization_id: string;
  branch_id: string;
  terminal_id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  method: string;
  path: string;
  payload_json: string;
  payload_version: number;
  idempotency_key: string;
  retry_count: number;
  next_retry_at: string;
  status: 'pending' | 'delivered' | 'failed' | 'conflict';
  error_message: string | null;
  created_at: string;
  delivered_at: string | null;
}

export interface OutboxStats {
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
}

export interface SyncResult {
  success: boolean;
  transport: ActiveTransport;
  processedCount: number;
  failedCount: number;
  error?: string;
}

export interface PrintResult {
  success: boolean;
  error?: string;
}

export interface PosPlatform {
  getPlatform(): PosPlatformType;
  getHardwareCapabilities(): Promise<HardwareCapabilities>;
  synchronize(): Promise<SyncResult>;
}
