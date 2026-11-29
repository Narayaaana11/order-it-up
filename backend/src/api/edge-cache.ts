import type { Env } from './routes/pairing';

const QR_MENU_CACHE_TTL_SECONDS = 300;

export function qrMenuCacheKey(orgId: string, branchId: string): string {
  return `qr:menu:${orgId}:${branchId}`;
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

export async function invalidateBranchMenuCache(env: Env, orgId: string, branchId: string): Promise<void> {
  if (!env.EDGE_KV) return;
  try {
    await env.EDGE_KV.delete(qrMenuCacheKey(orgId, branchId));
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
    await Promise.all(
      (branches.results || []).map((branch) => env.EDGE_KV!.delete(qrMenuCacheKey(orgId, branch.id))),
    );
  } catch {
    // Best-effort cache invalidation.
  }
}
