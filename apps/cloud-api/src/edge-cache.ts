import type { Env } from './routes/pairing';

const QR_MENU_CACHE_TTL_SECONDS = 300;
export const AUTH_CACHE_TTL_SECONDS = 60;
export const CATALOG_CACHE_TTL_SECONDS = 300;
export const SETTINGS_CACHE_TTL_SECONDS = 120;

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

export async function invalidateBranchMenuCache(env: Env, orgId: string, branchId: string): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    await Promise.all([
      env.EDGE_KV.delete(qrMenuCacheKey(orgId, branchId)),
      env.EDGE_KV.delete(cloudCatalogCacheKey(orgId, 'categories')),
      env.EDGE_KV.delete(cloudCatalogCacheKey(orgId, 'products')),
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
      ...(branches.results || []).map((branch) => env.EDGE_KV!.delete(qrMenuCacheKey(orgId, branch.id))),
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
      await env.EDGE_KV.delete(cloudSettingsCacheKey(orgId, branchId));
    } else {
      const branches = await env.DB.prepare('SELECT id FROM branches WHERE organization_id = ?')
        .bind(orgId)
        .all<{ id: string }>();
      await Promise.all([
        env.EDGE_KV.delete(cloudSettingsCacheKey(orgId, '')),
        ...(branches.results || []).map((b) => env.EDGE_KV!.delete(cloudSettingsCacheKey(orgId, b.id))),
      ]);
    }
  } catch {
    // Best-effort cache invalidation.
  }
}
