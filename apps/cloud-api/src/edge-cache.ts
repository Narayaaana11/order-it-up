import type { Env } from './routes/pairing';

const QR_MENU_CACHE_TTL_SECONDS = 300;
export const AUTH_CACHE_TTL_SECONDS = 60;
export const CATALOG_CACHE_TTL_SECONDS = 300;
export const SETTINGS_CACHE_TTL_SECONDS = 120;
export const BOOTSTRAP_CACHE_TTL_SECONDS = 120;
export const REPORT_CACHE_TTL_SECONDS = 45;

// Per-isolate in-flight deduplication to prevent cache stampedes on concurrent misses.
const inFlightReads = new Map<string, Promise<unknown>>();

export async function withInFlightDedup<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inFlightReads.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = loader().finally(() => {
    inFlightReads.delete(key);
  });
  inFlightReads.set(key, promise);
  return promise;
}

export function qrMenuCacheKey(orgId: string, branchId: string): string {
  return `qr:menu:${orgId}:${branchId}`;
}

export function orgAccessCacheKey(orgId: string): string {
  return `auth:org_access:${orgId}`;
}

export function userMembershipsCacheKey(orgId: string, userId: string): string {
  return `auth:memberships:${orgId}:${userId}`;
}

export function tokenRevocationCacheKey(tokenHash: string): string {
  return `auth:revoked:${tokenHash}`;
}

export function cloudCatalogCacheKey(orgId: string, kind: 'categories' | 'products'): string {
  return `catalog:${orgId}:${kind}`;
}

export function cloudSettingsCacheKey(orgId: string, branchId = ''): string {
  return `settings:${orgId}:${branchId || 'org'}`;
}

export function settingsBundleCacheKey(orgId: string, branchId = ''): string {
  return `settings:bundle:v1:${orgId}:${branchId || 'org'}`;
}

export function posBootstrapCacheKey(orgId: string, branchId = ''): string {
  return `pos:bootstrap:v1:${orgId}:${branchId || 'org'}`;
}

export function reportVersionKey(orgId: string): string {
  return `report:ver:${orgId}`;
}

export function reportCacheKey(orgId: string, version: string, routeKey: string): string {
  return `report:v1:${orgId}:${version}:${routeKey}`;
}

export async function getCachedJson<T>(env: Env, key: string): Promise<T | null> {
  if (!env.EDGE_KV) return null;
  try {
    return await env.EDGE_KV.get<T>(key, 'json');
  } catch {
    return null;
  }
}

export async function putCachedJson(
  env: Env,
  key: string,
  value: unknown,
  expirationTtl = QR_MENU_CACHE_TTL_SECONDS,
): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    await env.EDGE_KV.put(key, JSON.stringify(value), { expirationTtl });
  } catch {
    // Cache writes are best-effort; never fail a request if KV quota is reached.
  }
}

export async function deleteCachedKey(env: Env, key: string): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    await env.EDGE_KV.delete(key);
  } catch {
    // Best-effort cache invalidation.
  }
}

export async function getReportVersion(env: Env, orgId: string): Promise<string> {
  if (!env.EDGE_KV) return '0';
  try {
    const val = await env.EDGE_KV.get(reportVersionKey(orgId));
    return val || '1';
  } catch {
    return '0';
  }
}

export async function invalidateReportCache(env: Env, orgId: string): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    await env.EDGE_KV.put(reportVersionKey(orgId), String(Date.now()), { expirationTtl: 86400 });
  } catch {
    // Best-effort cache invalidation.
  }
}

export async function invalidateBranchMenuCache(env: Env, orgId: string, branchId: string): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    await Promise.all([
      env.EDGE_KV.delete(qrMenuCacheKey(orgId, branchId)),
      env.EDGE_KV.delete(cloudCatalogCacheKey(orgId, 'categories')),
      env.EDGE_KV.delete(cloudCatalogCacheKey(orgId, 'products')),
      env.EDGE_KV.delete(posBootstrapCacheKey(orgId, branchId)),
      env.EDGE_KV.delete(posBootstrapCacheKey(orgId, '')),
    ]);
  } catch {
    // Best-effort cache invalidation.
  }
}

export async function invalidateOrgMenuCache(env: Env, orgId: string): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    const branches = await env.DB.prepare('SELECT id FROM branches WHERE organization_id = ?')
      .bind(orgId)
      .all<{ id: string }>();
    await Promise.all([
      env.EDGE_KV.delete(cloudCatalogCacheKey(orgId, 'categories')),
      env.EDGE_KV.delete(cloudCatalogCacheKey(orgId, 'products')),
      env.EDGE_KV.delete(posBootstrapCacheKey(orgId, '')),
      ...(branches.results || []).flatMap((branch) => [
        env.EDGE_KV!.delete(qrMenuCacheKey(orgId, branch.id)),
        env.EDGE_KV!.delete(posBootstrapCacheKey(orgId, branch.id)),
      ]),
    ]);
  } catch {
    // Best-effort cache invalidation.
  }
}

export async function invalidateOrgAccessCache(env: Env, orgId: string): Promise<void> {
  await deleteCachedKey(env, orgAccessCacheKey(orgId));
}

export async function invalidateUserMembershipsCache(env: Env, orgId: string, userId: string): Promise<void> {
  await deleteCachedKey(env, userMembershipsCacheKey(orgId, userId));
}

export async function invalidateSettingsCache(env: Env, orgId: string, branchId = ''): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    if (branchId) {
      await Promise.all([
        env.EDGE_KV.delete(cloudSettingsCacheKey(orgId, branchId)),
        env.EDGE_KV.delete(settingsBundleCacheKey(orgId, branchId)),
        env.EDGE_KV.delete(posBootstrapCacheKey(orgId, branchId)),
      ]);
    } else {
      const branches = await env.DB.prepare('SELECT id FROM branches WHERE organization_id = ?')
        .bind(orgId)
        .all<{ id: string }>();
      await Promise.all([
        env.EDGE_KV.delete(cloudSettingsCacheKey(orgId, '')),
        env.EDGE_KV.delete(settingsBundleCacheKey(orgId, '')),
        env.EDGE_KV.delete(posBootstrapCacheKey(orgId, '')),
        ...(branches.results || []).flatMap((b) => [
          env.EDGE_KV!.delete(cloudSettingsCacheKey(orgId, b.id)),
          env.EDGE_KV!.delete(settingsBundleCacheKey(orgId, b.id)),
          env.EDGE_KV!.delete(posBootstrapCacheKey(orgId, b.id)),
        ]),
      ]);
    }
  } catch {
    // Best-effort cache invalidation.
  }
}
