'use client';

import { create } from 'zustand';
import api from '@/lib/api';
import {
  LEGACY_PLAN_ENTITLEMENTS,
  normalizeEntitlements,
  type FeatureKey,
  type PlanEntitlements,
} from '@shared/feature-catalog';

export interface SubscriptionSnapshot {
  status: string;
  plan: string;
  planName?: string;
  billingCycle: 'monthly' | 'yearly';
  amountMinor: number | null;
  isCustomBundle: boolean;
  quoteNotes?: string | null;
  trialExpiresAt: string | null;
  currentPeriodEnd: string | null;
  gracePeriodEnd: string | null;
  daysRemaining: number;
  isInGracePeriod: boolean;
  isOperational: boolean;
  entitlements: PlanEntitlements;
}

interface SubscriptionState {
  subscription: SubscriptionSnapshot | null;
  loaded: boolean;
  loading: boolean;
  fetchSubscription: () => Promise<void>;
  hasFeature: (feature: FeatureKey) => boolean;
}

const DEFAULT_SNAPSHOT: SubscriptionSnapshot = {
  status: 'trial',
  plan: 'pro',
  billingCycle: 'monthly',
  amountMinor: null,
  isCustomBundle: false,
  trialExpiresAt: null,
  currentPeriodEnd: null,
  gracePeriodEnd: null,
  daysRemaining: 14,
  isInGracePeriod: false,
  isOperational: true,
  entitlements: LEGACY_PLAN_ENTITLEMENTS.pro,
};

export const useSubscriptionStore = create<SubscriptionState>((set, get) => ({
  subscription: null,
  loaded: false,
  loading: false,

  fetchSubscription: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const { data } = await api.get('/subscription');
      const rawSub = data?.subscription || {};
      const rawEntitlements = data?.access?.entitlements || rawSub?.entitlements || null;
      const planFallback = rawSub.plan === 'enterprise' || rawSub.plan === 'pro' || rawSub.plan === 'starter'
        ? rawSub.plan
        : 'starter';
      const entitlements = normalizeEntitlements(rawEntitlements, planFallback);

      set({
        subscription: {
          status: rawSub.status || 'trial',
          plan: rawSub.plan || 'pro',
          planName: rawSub.plan_name || rawSub.planName,
          billingCycle: rawSub.billing_cycle === 'yearly' || rawSub.billingCycle === 'yearly' ? 'yearly' : 'monthly',
          amountMinor: typeof rawSub.amount_minor === 'number'
            ? rawSub.amount_minor
            : typeof rawSub.amountMinor === 'number'
              ? rawSub.amountMinor
              : null,
          isCustomBundle: Boolean(rawSub.is_custom_bundle ?? rawSub.isCustomBundle),
          quoteNotes: rawSub.quote_notes ?? null,
          trialExpiresAt: rawSub.trial_ends_at ?? rawSub.trialExpiresAt ?? null,
          currentPeriodEnd: rawSub.current_period_end ?? rawSub.currentPeriodEnd ?? null,
          gracePeriodEnd: rawSub.grace_period_end ?? rawSub.gracePeriodEnd ?? null,
          daysRemaining: typeof rawSub.daysRemaining === 'number' ? rawSub.daysRemaining : 14,
          isInGracePeriod: Boolean(rawSub.isInGracePeriod),
          isOperational: rawSub.isOperational !== false,
          entitlements,
        },
        loaded: true,
        loading: false,
      });
    } catch {
      set((state) => ({
        subscription: state.subscription || DEFAULT_SNAPSHOT,
        loaded: true,
        loading: false,
      }));
    }
  },

  hasFeature: (feature: FeatureKey) => {
    const sub = get().subscription;
    if (!sub) return true; // Permissive until initial fetch completes
    if (!sub.isOperational) return false;
    if (!sub.isCustomBundle && sub.status === 'trial') return true;
    return Boolean(sub.entitlements[feature]);
  },
}));
