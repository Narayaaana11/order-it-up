'use client';

import { create } from 'zustand';
import type { Category, Product, Table } from '@/lib/types';

export interface PosBootstrapSnapshot {
  business: Record<string, any> | null;
  settings: Record<string, string | null>;
  categories: Category[];
  products: Product[];
  tables: Table[];
  updatedAt: number;
}

interface PosDataCacheState {
  snapshots: Record<string, PosBootstrapSnapshot>;
  getSnapshot: (key: string) => PosBootstrapSnapshot | null;
  setSnapshot: (key: string, partial: Partial<PosBootstrapSnapshot>) => void;
  clearSnapshot: (key?: string) => void;
}

const STORAGE_PREFIX = 'oiu_pos_cache_v1:';
const MAX_CACHE_AGE_MS = 10 * 60 * 1000; // 10 minutes stale-while-revalidate window

function readSessionSnapshot(key: string): PosBootstrapSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PosBootstrapSnapshot;
    if (!parsed || typeof parsed.updatedAt !== 'number') return null;
    if (Date.now() - parsed.updatedAt > MAX_CACHE_AGE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionSnapshot(key: string, snapshot: PosBootstrapSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors
  }
}

export function getPosCacheKey(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const tenantRaw = localStorage.getItem('tenant');
    const tenant = tenantRaw ? (JSON.parse(tenantRaw) as { id?: string | number }) : null;
    const branchId = sessionStorage.getItem('oiu_active_branch_id') || 'default';
    return `${tenant?.id || 'default'}:${branchId}`;
  } catch {
    return 'default';
  }
}

export const usePosDataCacheStore = create<PosDataCacheState>((set, get) => ({
  snapshots: {},
  getSnapshot: (key) => {
    const mem = get().snapshots[key];
    if (mem && Date.now() - mem.updatedAt <= MAX_CACHE_AGE_MS) {
      return mem;
    }
    const stored = readSessionSnapshot(key);
    if (stored) {
      set((state) => ({
        snapshots: { ...state.snapshots, [key]: stored },
      }));
      return stored;
    }
    return null;
  },
  setSnapshot: (key, partial) => {
    set((state) => {
      const existing = state.snapshots[key] || {
        business: null,
        settings: {},
        categories: [],
        products: [],
        tables: [],
        updatedAt: Date.now(),
      };
      const next: PosBootstrapSnapshot = {
        ...existing,
        ...partial,
        updatedAt: Date.now(),
      };
      writeSessionSnapshot(key, next);
      return {
        snapshots: { ...state.snapshots, [key]: next },
      };
    });
  },
  clearSnapshot: (key) => {
    if (!key) {
      set({ snapshots: {} });
      return;
    }
    set((state) => {
      const next = { ...state.snapshots };
      delete next[key];
      return { snapshots: next };
    });
  },
}));
