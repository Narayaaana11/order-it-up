'use client';

import { useState, useEffect, useCallback } from 'react';
import { 
  CheckCircle2, 
  XCircle, 
  ShieldCheck, 
  Sparkles, 
  RefreshCw, 
  KeyRound, 
  AlertTriangle,
  Lock
} from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { FEATURE_CATALOG, normalizeEntitlements, type PlanEntitlements } from '@shared/feature-catalog';

export type { PlanEntitlements };

export interface SubscriptionInfo {
  status: 'trial' | 'active' | 'past_due' | 'grace_period' | 'suspended' | 'cancelled' | 'expired';
  plan: string;
  planName?: string;
  billingCycle?: 'monthly' | 'yearly';
  amountMinor?: number | null;
  isCustomBundle?: boolean;
  trialExpiresAt: string | null;
  currentPeriodEnd: string | null;
  gracePeriodEnd: string | null;
  daysRemaining: number | null;
  isInGracePeriod: boolean;
  isOperational: boolean;
  licenseKey: string | null;
  entitlements: PlanEntitlements;
  storeName: string;
  storeId: string;
}

function normalizeSubscriptionResponse(data: Record<string, unknown> | null | undefined): SubscriptionInfo | null {
  const raw = data?.subscription as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object') return null;

  const status = (String(raw.status || 'active')) as SubscriptionInfo['status'];
  const plan = String(raw.plan || 'pro');
  const planFallback = plan === 'enterprise' || plan === 'pro' || plan === 'starter' ? plan : 'pro';
  const currentPeriodEnd = (raw.currentPeriodEnd ?? raw.current_period_end ?? null) as string | null;
  const trialExpiresAt = (raw.trialExpiresAt ?? raw.trial_ends_at ?? null) as string | null;
  const gracePeriodEnd = (raw.gracePeriodEnd ?? raw.grace_period_end ?? null) as string | null;
  const expiryIso = currentPeriodEnd || trialExpiresAt || gracePeriodEnd;

  let daysRemaining: number | null = typeof raw.daysRemaining === 'number' ? raw.daysRemaining : null;
  if (daysRemaining === null && expiryIso) {
    const diffMs = new Date(expiryIso).getTime() - Date.now();
    if (Number.isFinite(diffMs)) {
      daysRemaining = Math.max(0, Math.ceil(diffMs / 86_400_000));
    }
  }

  const access = data?.access as { allowed?: boolean; entitlements?: PlanEntitlements } | undefined;
  const isOperational = typeof raw.isOperational === 'boolean'
    ? raw.isOperational
    : (access?.allowed !== false && !['suspended', 'cancelled', 'expired'].includes(String(status).toLowerCase()));

  return {
    status,
    plan,
    planName: (raw.planName || raw.plan_name || undefined) as string | undefined,
    billingCycle: raw.billingCycle === 'yearly' || raw.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
    amountMinor: typeof raw.amountMinor === 'number'
      ? raw.amountMinor
      : typeof raw.amount_minor === 'number'
        ? raw.amount_minor
        : null,
    isCustomBundle: Boolean(raw.isCustomBundle ?? raw.is_custom_bundle),
    trialExpiresAt,
    currentPeriodEnd,
    gracePeriodEnd,
    daysRemaining,
    isInGracePeriod: Boolean(raw.isInGracePeriod),
    isOperational,
    licenseKey: (raw.licenseKey ?? raw.license_key ?? null) as string | null,
    entitlements: normalizeEntitlements((access?.entitlements || raw.entitlements || null) as Parameters<typeof normalizeEntitlements>[0], planFallback),
    storeName: String(raw.storeName || ''),
    storeId: String(raw.storeId || ''),
  };
}

export function SubscriptionManager({ isAdmin }: { isAdmin: boolean }) {
  const [subInfo, setSubInfo] = useState<SubscriptionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [activatingLicense, setActivatingLicense] = useState(false);

  const fetchSubscription = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/subscription');
      const normalized = normalizeSubscriptionResponse(res.data);
      if (normalized) {
        setSubInfo(normalized);
      }
    } catch (err: unknown) {
      console.error('Failed to load subscription status:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    api.get('/subscription')
      .then((res) => {
        if (ignore) return;
        const normalized = normalizeSubscriptionResponse(res.data);
        if (normalized) setSubInfo(normalized);
      })
      .catch((err: unknown) => {
        if (!ignore) console.error('Failed to load subscription status:', err);
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => { ignore = true; };
  }, []);

  // Handle offline commercial license activation (Asymmetric Ed25519)
  const handleActivateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseKeyInput.trim()) {
      toast.error('Please enter a commercial license key.');
      return;
    }

    try {
      setActivatingLicense(true);
      const res = await api.post('/subscription/activate', {
        licenseKey: licenseKeyInput.trim(),
      });

      if (res.data?.ok) {
        toast.success(res.data.message || 'License activated successfully!');
        setLicenseKeyInput('');
        fetchSubscription();
      } else {
        toast.error(res.data?.error || 'Failed to activate license');
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'License verification failed';
      toast.error(msg);
    } finally {
      setActivatingLicense(false);
    }
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'active':
        return <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300"><CheckCircle2 size={13} /> Active</span>;
      case 'trial':
        return <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-300"><Sparkles size={13} /> Trial Period</span>;
      case 'grace_period':
        return <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300"><AlertTriangle size={13} /> Grace Period (7 Days)</span>;
      case 'suspended':
      case 'expired':
        return <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-300"><XCircle size={13} /> Expired / Suspended</span>;
      default:
        return <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-neutral-100 text-neutral-800">{status || 'Unknown'}</span>;
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      {/* 1. Header & Live Subscription Status Overview */}
      <div className="bg-card rounded-2xl border-2 border-border p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-brand/10 text-brand rounded-xl">
              <ShieldCheck size={28} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-foreground">Commercial License & Plan</h2>
                {getStatusBadge(subInfo?.status)}
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">
                Manage your Order It Up active commercial plan, online billing, and offline license keys.
              </p>
            </div>
          </div>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={fetchSubscription} 
            disabled={loading}
            className="self-start sm:self-auto gap-2"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>

        {/* Status Metrics Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6">
          <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Current Plan</p>
            <p className="text-lg font-bold text-foreground capitalize mt-1">
              {subInfo?.isCustomBundle
                ? 'Custom Feature Bundle'
                : subInfo?.planName
                  ? subInfo.planName
                  : subInfo?.plan
                    ? `${subInfo.plan} Edition`
                    : loading
                      ? 'Loading...'
                      : 'Unavailable'}
            </p>
            {subInfo?.amountMinor != null && (
              <p className="text-xs text-muted-foreground mt-0.5">
                ₹{(subInfo.amountMinor / 100).toLocaleString('en-IN')} / {subInfo.billingCycle === 'yearly' ? 'year (2 mo free)' : 'month'}
              </p>
            )}
          </div>
          <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Operational Status</p>
            <p className="text-lg font-bold text-foreground mt-1 flex items-center gap-1.5">
              {subInfo?.isOperational ? (
                <span className="text-emerald-600 flex items-center gap-1"><CheckCircle2 size={16} /> Operational</span>
              ) : (
                <span className="text-rose-600 flex items-center gap-1"><Lock size={16} /> Locked</span>
              )}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Days Remaining</p>
            <p className="text-lg font-bold text-foreground mt-1">
              {subInfo?.daysRemaining != null ? `${subInfo.daysRemaining} Days` : '—'}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-muted/40 border border-border/60">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Expiration Date</p>
            <p className="text-sm font-semibold text-foreground mt-1 truncate">
              {subInfo?.currentPeriodEnd 
                ? new Date(subInfo.currentPeriodEnd).toLocaleDateString(undefined, { dateStyle: 'medium' })
                : subInfo?.trialExpiresAt 
                  ? new Date(subInfo.trialExpiresAt).toLocaleDateString(undefined, { dateStyle: 'medium' })
                  : '—'}
            </p>
          </div>
        </div>

        {/* Active Entitlements Overview */}
        {subInfo?.entitlements && (
          <div className="mt-6 pt-6 border-t border-border">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Active Feature Modules ({subInfo.entitlements.maxTerminals >= 9999 ? 'Unlimited' : subInfo.entitlements.maxTerminals} POS {subInfo.entitlements.maxTerminals === 1 ? 'Terminal' : 'Terminals'})
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                <CheckCircle2 size={12} /> Core POS &amp; Free Bill UPI QR Included
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
              {FEATURE_CATALOG.map((feature) => {
                const enabled = Boolean(subInfo.entitlements[feature.key]);
                return (
                  <span
                    key={feature.key}
                    title={feature.description}
                    className={`flex items-center gap-1.5 p-2 rounded-lg border ${
                      enabled
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-muted/30 text-muted-foreground border-border'
                    }`}
                  >
                    {enabled ? (
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle size={14} className="shrink-0" />
                    )}
                    <span className="truncate">{feature.name}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Offline Asymmetric Commercial License Key Activation */}
      <div className="bg-card rounded-2xl border-2 border-border p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2.5 bg-neutral-100 rounded-xl text-neutral-800">
            <KeyRound size={22} />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Activate Offline Commercial License</h3>
            <p className="text-xs text-muted-foreground">
              Air-gapped restaurants and enterprise volume licenses can be activated using an asymmetric Ed25519 token.
            </p>
          </div>
        </div>

        <form onSubmit={handleActivateLicense} className="mt-4 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            placeholder="OIU2.ENTERPRISE.67c13400.STORE01.SIG..."
            value={licenseKeyInput}
            onChange={(e) => setLicenseKeyInput(e.target.value)}
            disabled={activatingLicense || !isAdmin}
            className="flex-1 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-mono placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-brand"
          />
          <Button 
            type="submit" 
            disabled={activatingLicense || !isAdmin || !licenseKeyInput.trim()}
            className="gap-2 shrink-0"
          >
            {activatingLicense ? 'Verifying...' : 'Activate Offline Key'}
          </Button>
        </form>
        <p className="text-[11px] text-muted-foreground mt-2">
          Note: Customer installations verify signed licenses against the official public key. Private keys are never held on premise.
        </p>
      </div>
    </div>
  );
}
