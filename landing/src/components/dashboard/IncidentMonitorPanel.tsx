"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, MonitorOff, RefreshCw, ShieldAlert } from "lucide-react";

type StaleTerminal = {
  id: string;
  terminal_name: string;
  app_version?: string | null;
  last_seen_at?: string | null;
  organization_name: string;
  branch_name?: string | null;
};

type FailedWebhook = {
  id: string;
  provider_event_id: string;
  event_type: string;
  status: string;
  error_message?: string | null;
  organization_name?: string | null;
  created_at: string;
};

type RestrictedOrg = {
  id: string;
  name: string;
  account_status: string;
  subscription_status?: string | null;
  plan_code?: string | null;
  grace_period_end?: string | null;
};

function dateLabel(value?: string | null): string {
  if (!value) return "Never";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "—"
    : parsed.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export default function IncidentMonitorPanel({
  apiBase,
  token,
  onSessionExpired,
}: {
  apiBase: string;
  token: string;
  onSessionExpired: () => void;
}) {
  const [staleTerminals, setStaleTerminals] = useState<StaleTerminal[]>([]);
  const [failedWebhooks, setFailedWebhooks] = useState<FailedWebhook[]>([]);
  const [restrictedOrgs, setRestrictedOrgs] = useState<RestrictedOrg[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadIncidents = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${apiBase}/api/platform-admin/incidents`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        credentials: "omit",
        cache: "no-store",
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      const data = (await response.json().catch(() => ({}))) as {
        stale_terminals?: StaleTerminal[];
        failed_webhooks?: FailedWebhook[];
        restricted_organizations?: RestrictedOrg[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "Could not load incident monitor.");
      setStaleTerminals(data.stale_terminals || []);
      setFailedWebhooks(data.failed_webhooks || []);
      setRestrictedOrgs(data.restricted_organizations || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load incident monitor.");
    } finally {
      setBusy(false);
    }
  }, [apiBase, onSessionExpired, token]);

  useEffect(() => {
    const handle = window.setTimeout(() => { void loadIncidents(); }, 0);
    return () => window.clearTimeout(handle);
  }, [loadIncidents]);

  return (
    <section className="space-y-4" aria-labelledby="incident-monitor-heading">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="incident-monitor-heading" className="text-lg font-extrabold text-slate-950">
            Terminal &amp; Billing Incident Monitor
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Live D1 monitoring of POS terminals offline &gt; 24 hours, failed payment webhooks, and restricted/grace-period tenants.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadIncidents()}
          disabled={busy}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Refresh
        </button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500"><MonitorOff className="h-3.5 w-3.5 text-amber-600" /> Stale Terminals (&gt;24h)</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-950">{staleTerminals.length}</p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500"><AlertTriangle className="h-3.5 w-3.5 text-rose-600" /> Failed / Pending Webhooks</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-950">{failedWebhooks.length}</p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500"><ShieldAlert className="h-3.5 w-3.5 text-orange-600" /> Restricted / Grace Tenants</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-slate-950">{restrictedOrgs.length}</p>
        </article>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-950">Offline / Stale POS Terminals</h3>
          <div className="mt-3 divide-y divide-slate-100">
            {staleTerminals.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{t.terminal_name}</p>
                  <p className="text-slate-500">{t.organization_name}{t.branch_name ? ` · ${t.branch_name}` : ""}</p>
                </div>
                <div className="text-right font-mono text-[11px] text-slate-500">
                  <p>{dateLabel(t.last_seen_at)}</p>
                  <p>{t.app_version || "Unknown ver"}</p>
                </div>
              </div>
            ))}
            {!staleTerminals.length && !busy && <p className="py-6 text-center text-xs text-slate-500">All paired terminals have checked in within 24 hours.</p>}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-950">Restricted &amp; Grace-Period Tenants</h3>
          <div className="mt-3 divide-y divide-slate-100">
            {restrictedOrgs.map((org) => (
              <div key={org.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{org.name}</p>
                  <p className="font-mono text-[11px] text-slate-500">{org.plan_code || "—"}</p>
                </div>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold capitalize text-amber-800">
                  {org.account_status !== "active" ? org.account_status : org.subscription_status || "restricted"}
                </span>
              </div>
            ))}
            {!restrictedOrgs.length && !busy && <p className="py-6 text-center text-xs text-slate-500">No suspended or grace-period organizations.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
