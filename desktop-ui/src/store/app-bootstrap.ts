'use client';

import api, { isCloudApiActive } from '@/lib/api';

export interface AppBootstrapData {
  subscription?: {
    plan?: string;
    status?: string;
    entitlements?: Record<string, boolean | number>;
  };
  business?: Record<string, any>;
  kds_enabled?: boolean;
  whatsapp_enabled?: boolean;
  whatsapp_status?: Record<string, any>;
  theme_mode?: string | null;
  cloud_account?: Record<string, any>;
  cloud?: Record<string, any>;
}

let cachedData: AppBootstrapData | null = null;
let cachedAt = 0;
let cachedTenantKey = '';
let inFlightPromise: Promise<AppBootstrapData | null> | null = null;

const BOOTSTRAP_TTL_MS = 60_000;

export function invalidateAppBootstrapCache(): void {
  cachedData = null;
  cachedAt = 0;
}

export async function fetchAppBootstrap(tenantKey: string, force = false): Promise<AppBootstrapData | null> {
  if (!isCloudApiActive()) return null;

  const now = Date.now();
  if (!force && cachedData && cachedTenantKey === tenantKey && now - cachedAt < BOOTSTRAP_TTL_MS) {
    return cachedData;
  }

  if (inFlightPromise && cachedTenantKey === tenantKey) {
    return inFlightPromise;
  }

  cachedTenantKey = tenantKey;
  inFlightPromise = api
    .get<AppBootstrapData>('/app/bootstrap')
    .then((res) => {
      cachedData = res.data;
      cachedAt = Date.now();
      return res.data;
    })
    .catch(() => null)
    .finally(() => {
      inFlightPromise = null;
    });

  return inFlightPromise;
}
