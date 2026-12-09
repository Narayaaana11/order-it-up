import { create } from "zustand";
import {
  configureApiClient,
  DEFAULT_CLOUD_API_URL,
  DEFAULT_CLOUD_WS_URL,
  apiService,
} from "../services/api";
import { realtimeClient } from "../services/realtime";
import { deleteSecureItem, getSecureItem, setSecureItem } from "../services/storage";
import type { Branch, ConnectionMode, StaffUser } from "../types/pos";

const KEY_TOKEN = "oiu_access_token";
const KEY_USER = "oiu_user";
const KEY_BRANCH_ID = "oiu_branch_id";

interface AuthState {
  token: string | null;
  user: StaffUser | null;
  branches: Branch[];
  activeBranchId: string | null;
  mode: ConnectionMode;
  baseUrl: string;
  businessName: string;
  isHydrated: boolean;
  isOnline: boolean;
  hydrate: () => Promise<void>;
  refreshWorkspaceContext: () => Promise<void>;
  setActiveBranch: (branchId: string) => Promise<void>;
  loginWithCredentials: (email: string, password: string) => Promise<void>;
  setOnlineStatus: (online: boolean) => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => {
  const syncApiConfig = (token: string | null, branchId: string | null) => {
    configureApiClient(() => ({
      token,
      baseUrl: DEFAULT_CLOUD_API_URL,
      branchId,
      onRefreshToken: async (nextToken, nextUser) => {
        await setSecureItem(KEY_TOKEN, nextToken);
        await setSecureItem(KEY_USER, JSON.stringify(nextUser));
        set({ token: nextToken, user: nextUser });
      },
      onAuthFailure: async () => {
        await get().logout();
      },
    }));
  };

  return {
    token: null,
    user: null,
    branches: [],
    activeBranchId: null,
    mode: "cloud",
    baseUrl: DEFAULT_CLOUD_API_URL,
    businessName: "Order It Up POS",
    isHydrated: false,
    isOnline: true,

    hydrate: async () => {
      try {
        const [token, userJson, savedBranchId] = await Promise.all([
          getSecureItem(KEY_TOKEN),
          getSecureItem(KEY_USER),
          getSecureItem(KEY_BRANCH_ID),
        ]);
        const parsedUser = userJson ? (JSON.parse(userJson) as StaffUser) : null;
        const resolvedBranchId = savedBranchId || parsedUser?.assigned_branch_id || null;

        syncApiConfig(token, resolvedBranchId);
        set({
          token,
          user: parsedUser,
          activeBranchId: resolvedBranchId,
          baseUrl: DEFAULT_CLOUD_API_URL,
        });

        if (token) {
          await get().refreshWorkspaceContext();
          realtimeClient.connect({
            wsBaseUrl: DEFAULT_CLOUD_WS_URL,
            token,
            branchId: get().activeBranchId,
          });
        }
        set({ isHydrated: true });
      } catch {
        syncApiConfig(null, null);
        set({ isHydrated: true });
      }
    },

    refreshWorkspaceContext: async () => {
      try {
        const [meRes, branchRes] = await Promise.all([
          apiService.me().catch(() => null),
          apiService.listBranches().catch(() => ({ branches: [] })),
        ]);
        const branches = branchRes?.branches || [];
        const currentBranchId = get().activeBranchId;
        const nextBranchId =
          branches.find((b) => b.id === currentBranchId)?.id ||
          meRes?.user?.assigned_branch_id ||
          branches[0]?.id ||
          null;

        if (nextBranchId) {
          await setSecureItem(KEY_BRANCH_ID, nextBranchId);
        }
        const businessName =
          meRes?.tenant?.business_name ||
          meRes?.tenant?.name ||
          meRes?.user?.organization_name ||
          get().businessName;

        syncApiConfig(get().token, nextBranchId);
        set({
          user: meRes?.user || get().user,
          branches,
          activeBranchId: nextBranchId,
          businessName,
          isOnline: true,
        });
      } catch {
        set({ isOnline: false });
      }
    },

    setActiveBranch: async (branchId) => {
      await setSecureItem(KEY_BRANCH_ID, branchId);
      syncApiConfig(get().token, branchId);
      set({ activeBranchId: branchId });
      if (get().token) {
        realtimeClient.connect({
          wsBaseUrl: DEFAULT_CLOUD_WS_URL,
          token: get().token,
          branchId,
        });
      }
    },

    loginWithCredentials: async (email, password) => {
      const res = await apiService.login(email.trim(), password);
      const token = res.access_token || res.token;
      if (!token) throw new Error("Missing access token in login response");

      await setSecureItem(KEY_TOKEN, token);
      await setSecureItem(KEY_USER, JSON.stringify(res.user));
      const initialBranch = res.user.assigned_branch_id || null;
      syncApiConfig(token, initialBranch);
      set({ token, user: res.user, activeBranchId: initialBranch, isOnline: true });

      await get().refreshWorkspaceContext();
      realtimeClient.connect({
        wsBaseUrl: DEFAULT_CLOUD_WS_URL,
        token,
        branchId: get().activeBranchId,
      });
    },

    setOnlineStatus: (online) => set({ isOnline: online }),

    logout: async () => {
      try {
        if (get().token) {
          await apiService.logout();
        }
      } catch {
        // Ignore network errors on logout
      }
      realtimeClient.disconnect();
      await deleteSecureItem(KEY_TOKEN);
      await deleteSecureItem(KEY_USER);
      await deleteSecureItem(KEY_BRANCH_ID);
      syncApiConfig(null, null);
      set({ token: null, user: null, branches: [], activeBranchId: null });
    },
  };
});
