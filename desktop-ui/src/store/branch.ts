import { create } from 'zustand';
import api, { isCloudApiActive } from '@/lib/api';

export interface BranchOption {
  id: string;
  name: string;
  code?: string;
  is_main_branch?: number | boolean;
  status?: string;
}

const LEGACY_BRANCH_KEY = 'selected_branch_id';
const LEGACY_SESSION_BRANCH_KEY = 'oiu_active_branch_id';
const ORG_BRANCH_PREFIX = 'selected_branch_by_org:';

function readOrgBranchPref(orgId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(`${ORG_BRANCH_PREFIX}${orgId}`);
  } catch {
    return null;
  }
}

function writeOrgBranchPref(orgId: string, branchId: string) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${ORG_BRANCH_PREFIX}${orgId}`, branchId);
  } catch {}
}

function syncLegacyBranchStorage(concreteBranchId: string) {
  if (typeof window === 'undefined') return;
  try {
    if (concreteBranchId) {
      localStorage.setItem(LEGACY_BRANCH_KEY, concreteBranchId);
      sessionStorage.setItem(LEGACY_SESSION_BRANCH_KEY, concreteBranchId);
    } else {
      localStorage.removeItem(LEGACY_BRANCH_KEY);
      sessionStorage.removeItem(LEGACY_SESSION_BRANCH_KEY);
    }
  } catch {}
}

function computeCanSelectAll(branches: BranchOption[], role?: string | null, assignedBranchId?: string | null): boolean {
  if (branches.length <= 1) return false;
  if (assignedBranchId) return false;
  const normalizedRole = String(role || '').toLowerCase();
  return ['owner', 'admin', 'manager', 'accountant'].includes(normalizedRole);
}

function pickDefaultConcreteBranch(branches: BranchOption[], assignedBranchId?: string | null): string {
  if (assignedBranchId) {
    const assigned = branches.find((b) => String(b.id) === String(assignedBranchId));
    if (assigned) return String(assigned.id);
  }
  const main = branches.find((b) => Number(b.is_main_branch) === 1 || b.is_main_branch === true);
  return String((main || branches[0])?.id || '');
}

let inflightLoadOrgId: string | null = null;
let inflightLoadPromise: Promise<void> | null = null;

interface BranchState {
  orgId: string | null;
  branches: BranchOption[];
  selectedBranchId: string; // 'all' or validated branch.id or ''
  resolved: boolean;
  loading: boolean;
  canSelectAll: boolean;

  reset: () => void;
  loadBranches: (orgId: string, role?: string | null, assignedBranchId?: string | null) => Promise<void>;
  setSelectedBranchId: (branchId: string) => void;
  getEffectiveBranchId: () => string;
  getQueryBranchId: () => string | undefined;
}

export const useBranchStore = create<BranchState>((set, get) => ({
  orgId: null,
  branches: [],
  selectedBranchId: '',
  resolved: false,
  loading: false,
  canSelectAll: false,

  reset: () => {
    inflightLoadOrgId = null;
    inflightLoadPromise = null;
    syncLegacyBranchStorage('');
    set({
      orgId: null,
      branches: [],
      selectedBranchId: '',
      resolved: false,
      loading: false,
      canSelectAll: false,
    });
  },

  loadBranches: async (orgId, role, assignedBranchId) => {
    if (!orgId) return;
    if (!isCloudApiActive()) {
      set({ orgId, branches: [], selectedBranchId: '', resolved: true, loading: false, canSelectAll: false });
      return;
    }

    const current = get();
    if (current.resolved && current.orgId === orgId) {
      return;
    }
    if (inflightLoadPromise && inflightLoadOrgId === orgId) {
      return inflightLoadPromise;
    }

    // If switching organizations, immediately clear stale branch selection
    if (current.orgId && current.orgId !== orgId) {
      syncLegacyBranchStorage('');
      set({ orgId, branches: [], selectedBranchId: '', resolved: false, loading: true, canSelectAll: false });
    } else {
      set({ orgId, loading: true });
    }

    inflightLoadOrgId = orgId;
    inflightLoadPromise = (async () => {
      try {
        const { data } = await api.get('/branches');
        const rawList = Array.isArray(data?.branches) ? data.branches : (Array.isArray(data) ? data : []);
        const branches: BranchOption[] = rawList.map((b: any) => ({
          id: String(b.id),
          name: String(b.name || b.code || b.id),
          code: b.code ? String(b.code) : undefined,
          is_main_branch: b.is_main_branch,
          status: b.status ? String(b.status) : undefined,
        }));

        // Abort if tenant changed while request was in flight
        if (inflightLoadOrgId !== orgId) return;

        const canSelectAll = computeCanSelectAll(branches, role, assignedBranchId);
        const savedPref = readOrgBranchPref(orgId);
        const fallbackConcrete = pickDefaultConcreteBranch(branches, assignedBranchId);

        let chosen = '';
        if (savedPref === 'all' && canSelectAll) {
          chosen = 'all';
        } else if (savedPref && branches.some((b) => b.id === savedPref)) {
          chosen = savedPref;
        } else if (canSelectAll) {
          chosen = 'all';
        } else {
          chosen = fallbackConcrete;
        }

        if (chosen) {
          writeOrgBranchPref(orgId, chosen);
        }
        const effectiveConcrete = chosen === 'all' ? fallbackConcrete : chosen;
        syncLegacyBranchStorage(effectiveConcrete);

        set({
          orgId,
          branches,
          selectedBranchId: chosen,
          resolved: true,
          loading: false,
          canSelectAll,
        });

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('selected_branch_changed'));
        }
      } catch {
        if (inflightLoadOrgId === orgId) {
          set({ orgId, branches: [], selectedBranchId: '', resolved: true, loading: false, canSelectAll: false });
        }
      } finally {
        if (inflightLoadOrgId === orgId) {
          inflightLoadPromise = null;
        }
      }
    })();

    return inflightLoadPromise;
  },

  setSelectedBranchId: (branchId) => {
    const { orgId, branches, canSelectAll } = get();
    if (!orgId) return;

    const isValidAll = branchId === 'all' && canSelectAll;
    const isValidBranch = branches.some((b) => b.id === branchId);
    if (!isValidAll && !isValidBranch) return;

    writeOrgBranchPref(orgId, branchId);
    const effectiveConcrete = branchId === 'all' ? pickDefaultConcreteBranch(branches) : branchId;
    syncLegacyBranchStorage(effectiveConcrete);

    set({ selectedBranchId: branchId });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('selected_branch_changed'));
    }
  },

  getEffectiveBranchId: () => {
    const { selectedBranchId, branches } = get();
    if (selectedBranchId && selectedBranchId !== 'all' && branches.some((b) => b.id === selectedBranchId)) {
      return selectedBranchId;
    }
    return pickDefaultConcreteBranch(branches);
  },

  getQueryBranchId: () => {
    const { selectedBranchId, branches } = get();
    if (!selectedBranchId || selectedBranchId === 'all') return undefined;
    return branches.some((b) => b.id === selectedBranchId) ? selectedBranchId : undefined;
  },
}));
