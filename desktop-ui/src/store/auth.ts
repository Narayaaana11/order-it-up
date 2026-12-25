import { create } from 'zustand';
import api, { cloudApi, isCloudApiActive, isElectronEnvironment } from '@/lib/api';
import type { User, Tenant } from '@/lib/types';
import { usePosSettingsStore } from '@/store/pos-settings';
import { THEME_REHYDRATION_EVENT } from './theme';
// Keep registry import relative for auth tests running without alias resolver.
import { isLanguage, type Language } from '../lib/i18n/languages';
import { syncPrintPoliciesAtBootstrap } from '../lib/print-policy-bootstrap';
import { useConnectionModeStore } from '../store/connection-mode';
import { useBranchStore } from '../store/branch';
import { useSubscriptionStore } from '../store/subscription';
import { invalidateAppBootstrapCache } from '../store/app-bootstrap';

let authOperation = 0;

function syncTenantLanguage(t: Tenant | null | undefined) {
  const lang = t?.language;
  if (isLanguage(lang)) {
    usePosSettingsStore.getState().setLanguage(lang);
  }
}

function clearBillTemplateProvenance(): void {
  usePosSettingsStore.getState().setBillTemplateSource?.(null);
}

function isLocalServerCapable(): boolean {
  if (isElectronEnvironment()) return true;
  if (typeof window === 'undefined') return false;
  const { hostname, protocol } = window.location;
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local') || protocol === 'http:';
}

export type AuthMode = 'local' | 'cloud' | 'offline_stall';
export type LoginTargetMode = 'local' | 'cloud' | 'auto';

interface AuthState {
  user: User | null;
  token: string | null;
  tenants: Tenant[];
  currentTenant: Tenant | null;
  authMode: AuthMode;
  loading: boolean;
  /** Locale bundles that could not be warmed during auth/bootstrap. */
  printLanguageLoadErrors: Language[];

  login: (email: string, password: string, rememberMe?: boolean, mode?: LoginTargetMode) => Promise<void>;
  enterOfflineEventStallMode: (opts?: { stallName?: string; operatorName?: string; currency?: string }) => Promise<void>;
  pinLogin: (pin: string) => Promise<void>;
  quickLogin: (userId: string) => Promise<void>;
  selectTenant: (tenantId: number | string) => Promise<void>;
  logout: () => void;
  loadFromStorage: () => Promise<void>;
  updateCurrentTenant: (updates: Partial<Tenant>) => void;
}

/** Thrown when browser local storage is unavailable to persist session tokens. */
export class StorageUnavailableError extends Error {
  constructor() {
    super('Browser storage is unavailable');
    this.name = 'StorageUnavailableError';
  }
}

export const SESSION_MAX_AGE_MS = 28 * 24 * 60 * 60 * 1000;
const SESSION_EXPIRES_AT_KEY = 'oiu_session_expires_at';

function computeSessionExpiresAt(expiresAt?: string | null, expiresInSeconds?: number): number {
  if (expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed)) {
      return Math.min(parsed, Date.now() + SESSION_MAX_AGE_MS);
    }
  }
  if (typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0) {
    return Date.now() + Math.min(expiresInSeconds * 1000, SESSION_MAX_AGE_MS);
  }
  return Date.now() + SESSION_MAX_AGE_MS;
}

/** Persists session token and optional tenant in localStorage;
 * throws StorageUnavailableError if storage is disabled or unavailable. */
function persistSession(
  token: string,
  tenant: Tenant | null,
  mode: AuthMode = 'local',
  expiresAt?: string | null,
  expiresInSeconds?: number,
): void {
  try {
    localStorage.setItem('token', token);
    localStorage.setItem('cloud_token', token);
    localStorage.setItem('oiu_auth_mode', mode);
    localStorage.setItem(
      SESSION_EXPIRES_AT_KEY,
      String(computeSessionExpiresAt(expiresAt, expiresInSeconds)),
    );
    if (tenant) localStorage.setItem('tenant', JSON.stringify(tenant));
  } catch {
    throw new StorageUnavailableError();
  }
  // gh-513: ThemeSync boots pre-auth; re-hydrate once a token exists.
  // Guarded — non-browser envs have no window/event and login must not break.
  try {
    window.dispatchEvent(new Event(THEME_REHYDRATION_EVENT));
  } catch {
    // No window/event available — theme re-hydration is skipped.
  }
}

function buildTenantsFromResponse(data: any): Tenant[] {
  if (Array.isArray(data?.tenants) && data.tenants.length > 0) return data.tenants;
  if (data?.tenant) return [data.tenant];
  if (data?.user?.organization_id) {
    return [{
      id: data.user.organization_id,
      business_name: data.user.organization_name || 'Store',
      name: data.user.organization_name || 'Store',
      slug: (data.user.organization_name || 'store').toLowerCase().replace(/\s+/g, '-'),
      database_name: 'cloud_d1',
      business_type: 'restaurant',
      country: data.user.country || 'IN',
      currency: data.user.currency || 'INR',
      timezone: data.user.timezone || 'Asia/Kolkata',
      plan: 'saas_production',
      status: 'active',
      role: data.user.role || 'owner',
    }];
  }
  return [];
}

async function authenticateWithCloud(email: string, password: string, rememberMe: boolean): Promise<any> {
  try {
    const { data } = await cloudApi.post('/api/auth/login', { email, password, rememberMe });
    return data;
  } catch (err: any) {
    const status = err?.response?.status;
    if (status !== 401 && status !== 404) throw err;
    const { data } = await cloudApi.post('/api/platform-admin/login', { email, password });
    const adminEmail = data?.admin?.email || email;
    const adminRole = data?.admin?.role || 'platform_admin';
    return {
      access_token: data?.token,
      token: data?.token,
      user: {
        id: 'platform-admin',
        name: 'Super Administrator',
        email: adminEmail,
        role: adminRole,
      },
      tenant: {
        id: 'platform-hq',
        business_name: 'Order It Up Cloud HQ',
        name: 'Order It Up Cloud HQ',
        slug: 'cloud-hq',
        database_name: 'cloud_d1',
        business_type: 'restaurant',
        country: 'IN',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        plan: 'platform',
        status: 'active',
        role: adminRole,
      },
    };
  }
}

export const useAuthStore = create<AuthState>((set) => {
  const applyLocalAuthResponse = async (data: any, operation: number) => {
    if (operation !== authOperation) return;
    const token = data.access_token || data.token;
    const tenants: Tenant[] = Array.isArray(data.tenants) && data.tenants.length > 0
      ? data.tenants
      : (data.tenant ? [data.tenant] : []);
    const currentTenant = data.tenant || (tenants.length === 1 ? tenants[0] : null);
    persistSession(token, currentTenant);
    if (data.user) {
      try { localStorage.setItem('user', JSON.stringify(data.user)); } catch {}
    }
    syncTenantLanguage(currentTenant);
    const failedLanguages = currentTenant
      ? await syncPrintPoliciesAtBootstrap(currentTenant, usePosSettingsStore, () => operation === authOperation)
      : [];
    if (operation !== authOperation) return;
    set({
      user: data.user,
      token,
      tenants,
      currentTenant,
      printLanguageLoadErrors: failedLanguages,
    });
  };

  return {
  user: null,
  token: null,
  tenants: [],
  currentTenant: null,
  authMode: 'local',
  loading: true,
  printLanguageLoadErrors: [],

  login: async (email: string, password: string, rememberMe = false, mode: LoginTargetMode = 'auto') => {
    const operation = ++authOperation;
    clearBillTemplateProvenance();
    useBranchStore.getState().reset();
    const localCapable = isLocalServerCapable();
    const connState = useConnectionModeStore.getState();
    let resolvedMode: AuthMode =
      mode === 'local'
        ? 'local'
        : mode === 'cloud'
          ? 'cloud'
          : !localCapable
            ? 'cloud'
            : connState.mode === 'local'
              ? 'local'
              : isCloudApiActive() || (!connState.manualOffline && connState.isOnline)
                ? 'cloud'
                : 'local';
    let data: any;

    if (resolvedMode === 'cloud') {
      try {
        data = await authenticateWithCloud(email, password, rememberMe);
      } catch (err: any) {
        const status = err?.response?.status;
        if (mode === 'auto' && localCapable && (!err?.response || status === 401)) {
          useConnectionModeStore.getState().setMode('local', false);
          try { localStorage.setItem('oiu_auth_mode', 'local'); } catch {}
          const res = await api.post('/auth/login', { email, password, rememberMe });
          data = res.data;
          resolvedMode = 'local';
        } else {
          throw err;
        }
      }
    } else {
      try {
        const res = await api.post('/auth/login', { email, password, rememberMe });
        data = res.data;
      } catch (err: any) {
        if (mode === 'auto' && err?.response?.status === 401) {
          data = await authenticateWithCloud(email, password, rememberMe);
          resolvedMode = 'cloud';
        } else {
          throw err;
        }
      }
    }

    if (operation !== authOperation) return;
    if (resolvedMode === 'cloud') {
      useConnectionModeStore.getState().setMode('cloud', false);
    }
    const token = data.access_token || data.token;
    const tenants = buildTenantsFromResponse(data);
    const currentTenant = data.tenant || (tenants.length === 1 ? tenants[0] : null);
    persistSession(token, currentTenant, resolvedMode, data?.expires_at, data?.expires_in);
    if (data.user) {
      try { localStorage.setItem('user', JSON.stringify(data.user)); } catch {}
    }
    syncTenantLanguage(currentTenant);
    const failedLanguages = currentTenant && resolvedMode === 'local'
      ? await syncPrintPoliciesAtBootstrap(currentTenant, usePosSettingsStore, () => operation === authOperation)
      : [];
    if (operation !== authOperation) return;
    set({
      user: data.user,
      token,
      tenants,
      currentTenant,
      authMode: resolvedMode,
      printLanguageLoadErrors: failedLanguages,
    });
  },

  enterOfflineEventStallMode: async (opts) => {
    const operation = ++authOperation;
    clearBillTemplateProvenance();
    const stallName = (opts?.stallName || 'Event Stall POS').trim() || 'Event Stall POS';
    const operatorName = (opts?.operatorName || 'Stall Cashier').trim() || 'Stall Cashier';
    const currency = (opts?.currency || 'INR').trim().toUpperCase() || 'INR';
    const offlineTenant: Tenant = {
      id: 'offline-stall',
      business_name: stallName,
      name: stallName,
      slug: 'offline-stall',
      database_name: 'android_sqlite',
      business_type: 'restaurant',
      country: currency === 'INR' ? 'IN' : 'US',
      currency,
      timezone: currency === 'INR' ? 'Asia/Kolkata' : 'UTC',
      plan: 'offline_event',
      status: 'active',
      role: 'owner',
    };
    const offlineUser: User = {
      id: 'offline-stall-owner',
      name: operatorName,
      email: 'offline@stall.local',
      phone: '',
      role: 'owner',
      organization_id: 'offline-stall',
      organization_name: stallName,
    };
    const offlineToken = 'offline-stall-local-session';
    persistSession(offlineToken, offlineTenant, 'offline_stall');
    try {
      localStorage.setItem('user', JSON.stringify(offlineUser));
      localStorage.setItem('selected_branch_id', 'offline-stall-main');
    } catch {}
    useConnectionModeStore.getState().setMode('local', false);
    useConnectionModeStore.getState().setOnline(false);
    syncTenantLanguage(offlineTenant);
    if (operation !== authOperation) return;
    set({
      user: offlineUser,
      token: offlineToken,
      tenants: [offlineTenant],
      currentTenant: offlineTenant,
      authMode: 'offline_stall',
      loading: false,
      printLanguageLoadErrors: [],
    });
  },

  pinLogin: async (pin: string) => {
    const operation = ++authOperation;
    clearBillTemplateProvenance();
    const { data } = await api.post('/auth/pin-login', { pin });
    await applyLocalAuthResponse(data, operation);
  },

  quickLogin: async (userId: string) => {
    const operation = ++authOperation;
    clearBillTemplateProvenance();
    const { data } = await api.post('/auth/quick-login', { userId });
    await applyLocalAuthResponse(data, operation);
  },

  selectTenant: async (tenantId: number | string) => {
    const operation = ++authOperation;
    clearBillTemplateProvenance();
    const currentTenants = useAuthStore.getState().tenants;
    const authMode = useAuthStore.getState().authMode;
    const matched = currentTenants.find((t) => String(t.id) === String(tenantId)) || null;

    if ((authMode === 'cloud' || !isElectronEnvironment()) && matched) {
      useBranchStore.getState().reset();
      invalidateAppBootstrapCache();
      useSubscriptionStore.getState().resetSubscription();
      persistSession(useAuthStore.getState().token || '', matched, authMode);
      syncTenantLanguage(matched);
      set({ currentTenant: matched });
      if (authMode === 'cloud' && matched?.id) {
        const currentUser = useAuthStore.getState().user as { role?: string; assigned_branch_id?: string | null } | null;
        void useBranchStore.getState().loadBranches(
          String(matched.id),
          matched.role || currentUser?.role,
          currentUser?.assigned_branch_id,
        );
      }
      return;
    }

    const { data } = await api.post('/auth/tenants/select', { tenant_id: tenantId });
    if (operation !== authOperation) return;
    const token = data.access_token || data.token;
    persistSession(token, data.tenant, authMode);
    syncTenantLanguage(data.tenant);
    const failedLanguages = await syncPrintPoliciesAtBootstrap(data.tenant, usePosSettingsStore, () => operation === authOperation);
    if (operation !== authOperation) return;
    set({
      token,
      currentTenant: data.tenant,
      printLanguageLoadErrors: failedLanguages,
    });
  },

  logout: () => {
    ++authOperation;
    clearBillTemplateProvenance();
    useBranchStore.getState().reset();
    invalidateAppBootstrapCache();
    useSubscriptionStore.getState().resetSubscription();
    const savedMode = typeof window !== 'undefined' ? localStorage.getItem('oiu_auth_mode') : null;
    if (savedMode !== 'cloud') {
      api.post('/auth/logout').catch(() => {});
    }
    localStorage.removeItem('token');
    localStorage.removeItem('cloud_token');
    localStorage.removeItem('oiu_auth_mode');
    localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
    localStorage.removeItem('tenant');
    localStorage.removeItem('user');
    set({ user: null, token: null, tenants: [], currentTenant: null, authMode: 'local', printLanguageLoadErrors: [] });
  },

  updateCurrentTenant: (updates) => {
    set((state) => {
      if (!state.currentTenant) return state;
      const updated = { ...state.currentTenant, ...updates };
      localStorage.setItem('tenant', JSON.stringify(updated));
      return { currentTenant: updated };
    });
  },

  loadFromStorage: async () => {
    const operation = ++authOperation;
    clearBillTemplateProvenance();
    if (typeof window === 'undefined') {
      set({ loading: false, printLanguageLoadErrors: [] });
      return;
    }
    const rawExpiresAt = localStorage.getItem(SESSION_EXPIRES_AT_KEY);
    if (rawExpiresAt) {
      const expiresAtMs = Number(rawExpiresAt);
      if (Number.isFinite(expiresAtMs) && Date.now() >= expiresAtMs) {
        localStorage.removeItem('token');
        localStorage.removeItem('cloud_token');
        localStorage.removeItem('oiu_auth_mode');
        localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
        localStorage.removeItem('tenant');
        localStorage.removeItem('user');
        set({ user: null, token: null, tenants: [], currentTenant: null, authMode: 'cloud', loading: false, printLanguageLoadErrors: [] });
        return;
      }
    }
    const savedMode = localStorage.getItem('oiu_auth_mode');
    const localCapable = isLocalServerCapable();
    const resolvedMode: AuthMode = savedMode === 'offline_stall'
      ? 'offline_stall'
      : savedMode === 'local' && localCapable
        ? 'local'
        : (isCloudApiActive() || !localCapable || savedMode === 'cloud')
          ? 'cloud'
          : 'local';
    const token = resolvedMode === 'cloud'
      ? localStorage.getItem('cloud_token')
      : localStorage.getItem('token');
    const tenantStr = localStorage.getItem('tenant');
    let storedUser: User | null = null;
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) storedUser = JSON.parse(userStr) as User;
    } catch {}
    let currentTenant: Tenant | null = null;
    if (tenantStr) {
      try {
        const parsed = JSON.parse(tenantStr);
        if (parsed && typeof parsed === 'object' && (typeof parsed.id === 'number' || typeof parsed.id === 'string')) {
          currentTenant = parsed as Tenant;
        } else {
          localStorage.removeItem('tenant');
        }
      } catch {
        localStorage.removeItem('tenant');
      }
    }

    if (resolvedMode === 'offline_stall' && token && storedUser && currentTenant) {
      useConnectionModeStore.getState().setMode('local', false);
      useConnectionModeStore.getState().setOnline(false);
      syncTenantLanguage(currentTenant);
      set({
        user: storedUser,
        token,
        tenants: [currentTenant],
        currentTenant,
        authMode: 'offline_stall',
        loading: false,
        printLanguageLoadErrors: [],
      });
      return;
    }

    if (token) {
      const meRequest = resolvedMode === 'cloud'
        ? (storedUser?.role === 'platform_admin'
            ? cloudApi.get('/api/platform-admin/me').then(({ data }) => ({
                data: {
                  user: {
                    id: 'platform-admin',
                    name: 'Super Administrator',
                    email: data?.admin?.email || storedUser?.email || '',
                    role: data?.admin?.role || 'platform_admin',
                  },
                  tenant: currentTenant,
                },
              }))
            : cloudApi.get('/api/auth/me'))
        : api.get('/auth/me');

      await meRequest
        .then(({ data }) => {
          if (operation !== authOperation) return null;
          const tenants = buildTenantsFromResponse(data).length > 0
            ? buildTenantsFromResponse(data)
            : (currentTenant ? [currentTenant] : []);
          const activeTenantId = currentTenant ? String(currentTenant.id) : null;
          const freshTenant = activeTenantId ? tenants.find((t: Tenant) => String(t.id) === activeTenantId) : null;
          const resolved = freshTenant ?? (tenants.length === 1 ? tenants[0] : (currentTenant || null));
          if (resolved) {
            localStorage.setItem('tenant', JSON.stringify(resolved));
            currentTenant = resolved;
          }
          if (data.user) {
            try { localStorage.setItem('user', JSON.stringify(data.user)); } catch {}
          }
          if (resolvedMode === 'cloud' && !useConnectionModeStore.getState().manualOffline) {
            useConnectionModeStore.getState().setMode('cloud', false);
          }
          set({
            user: data.user,
            token,
            tenants,
            currentTenant: resolved,
            authMode: resolvedMode,
          });
          syncTenantLanguage(resolved);
          if (resolvedMode === 'cloud' && resolved?.id && data.user?.role !== 'platform_admin') {
            void useBranchStore.getState().loadBranches(
              String(resolved.id),
              resolved.role || data.user?.role,
              data.user?.assigned_branch_id,
            );
          }
          return resolved && resolvedMode === 'local'
            ? syncPrintPoliciesAtBootstrap(resolved, usePosSettingsStore, () => operation === authOperation)
            : [];
        })
        .then((failedLanguages) => {
          if (operation !== authOperation || failedLanguages === null) return;
          set({ loading: false, printLanguageLoadErrors: failedLanguages });
        })
        .catch((err) => {
          if (operation !== authOperation) return;
          // If unauthorized, clean up session
          if (err?.response?.status === 401) {
            localStorage.removeItem('token');
            localStorage.removeItem('cloud_token');
            localStorage.removeItem('oiu_auth_mode');
            localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
            localStorage.removeItem('tenant');
            localStorage.removeItem('user');
            set({ user: null, token: null, tenants: [], currentTenant: null, authMode: 'local' });
          } else if (storedUser && currentTenant) {
            // Network unreachable (offline event / zero internet): preserve cached session
            useConnectionModeStore.getState().setOnline(false);
            syncTenantLanguage(currentTenant);
            set({
              user: storedUser,
              token,
              tenants: [currentTenant],
              currentTenant,
              authMode: resolvedMode,
              loading: false,
              printLanguageLoadErrors: [],
            });
            return;
          }
          set({ loading: false, printLanguageLoadErrors: [] });
        });
    } else {
      set({ loading: false, printLanguageLoadErrors: [] });
    }
  },
};
});
