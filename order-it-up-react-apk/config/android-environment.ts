export interface AndroidEnvironmentConfig {
  appId: string;
  appName: string;
  cloudApiUrl: string;
  wsUrl: string;
  lanGatewayDefaultPort: number;
  kdsDefaultPort: number;
  waiterDefaultPort: number;
  outboxRetentionDays: number;
}

export const ANDROID_ENVIRONMENT: AndroidEnvironmentConfig = {
  appId: 'com.orderitup.reactpos',
  appName: 'Order It Up',
  cloudApiUrl:
    process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL ||
    'https://orderitup-cloud-api.narayaaana11.workers.dev',
  wsUrl:
    process.env.NEXT_PUBLIC_OIU_WS_URL ||
    'wss://orderitup-cloud-api.narayaaana11.workers.dev',
  lanGatewayDefaultPort: 3001,
  kdsDefaultPort: 3002,
  waiterDefaultPort: 3003,
  outboxRetentionDays: 7,
};
