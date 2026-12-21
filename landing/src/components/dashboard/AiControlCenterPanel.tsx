"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, RefreshCw, Server, Sparkles } from "lucide-react";

type AiProvider = {
  id: string;
  name: string;
  base_url: string;
  is_enabled: number;
  priority: number;
  status: string;
};

type AiModelConfig = {
  id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  role_tier: string;
  fallback_model_id?: string | null;
  is_enabled: number;
  version_tag: string;
};

type OrgUsage = {
  organization_id: string;
  requests_count: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd_micros: number;
};

type TelemetryBucket = {
  status: string;
  count: number;
  avg_latency_ms: number;
};

type AiPromptTemplate = {
  id: string;
  feature_key: string;
  version_tag: string;
  safety_policy: string;
  is_active: number;
};

type AiAnnouncement = {
  id: string;
  title: string;
  message: string;
  severity: string;
};

export default function AiControlCenterPanel({
  apiBase,
  token,
  onSessionExpired,
}: {
  apiBase: string;
  token: string;
  onSessionExpired: () => void;
}) {
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [models, setModels] = useState<AiModelConfig[]>([]);
  const [usage, setUsage] = useState<OrgUsage[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryBucket[]>([]);
  const [prompts, setPrompts] = useState<AiPromptTemplate[]>([]);
  const [announcements, setAnnouncements] = useState<AiAnnouncement[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadAiControlData = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };
      const [provRes, modRes, useRes, healthRes, promptRes, annRes] = await Promise.all([
        fetch(`${apiBase}/api/platform-admin/ai/providers`, { headers, credentials: "omit", cache: "no-store" }),
        fetch(`${apiBase}/api/platform-admin/ai/models`, { headers, credentials: "omit", cache: "no-store" }),
        fetch(`${apiBase}/api/platform-admin/ai/usage?days=30`, { headers, credentials: "omit", cache: "no-store" }),
        fetch(`${apiBase}/api/platform-admin/ai/health`, { headers, credentials: "omit", cache: "no-store" }),
        fetch(`${apiBase}/api/platform-admin/ai/prompts`, { headers, credentials: "omit", cache: "no-store" }),
        fetch(`${apiBase}/api/platform-admin/ai/announcements`, { headers, credentials: "omit", cache: "no-store" }),
      ]);

      if ([provRes, modRes, useRes, healthRes, promptRes, annRes].some((r) => r.status === 401)) {
        onSessionExpired();
        return;
      }

      const [provData, modData, useData, healthData, promptData, annData] = await Promise.all([
        provRes.json().catch(() => ({})) as Promise<{ providers?: AiProvider[]; error?: string }>,
        modRes.json().catch(() => ({})) as Promise<{ models?: AiModelConfig[]; error?: string }>,
        useRes.json().catch(() => ({})) as Promise<{ organizations?: OrgUsage[]; error?: string }>,
        healthRes.json().catch(() => ({})) as Promise<{ telemetry?: TelemetryBucket[]; error?: string }>,
        promptRes.json().catch(() => ({})) as Promise<{ prompts?: AiPromptTemplate[]; error?: string }>,
        annRes.json().catch(() => ({})) as Promise<{ announcements?: AiAnnouncement[]; error?: string }>,
      ]);

      setProviders(provData.providers || []);
      setModels(modData.models || []);
      setUsage(useData.organizations || []);
      setTelemetry(healthData.telemetry || []);
      setPrompts(promptData.prompts || []);
      setAnnouncements(annData.announcements || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load AI Control Centre.");
    } finally {
      setBusy(false);
    }
  }, [apiBase, onSessionExpired, token]);

  useEffect(() => {
    const handle = window.setTimeout(() => { void loadAiControlData(); }, 0);
    return () => window.clearTimeout(handle);
  }, [loadAiControlData]);

  const toggleProvider = async (p: AiProvider) => {
    try {
      const response = await fetch(`${apiBase}/api/platform-admin/ai/providers`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: p.id,
          name: p.name,
          base_url: p.base_url,
          priority: p.priority,
          status: p.status,
          is_enabled: p.is_enabled ? 0 : 1,
        }),
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      await loadAiControlData();
    } catch {
      setError("Failed to update AI provider state.");
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-purple-50 p-2 text-purple-600">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">AI Control Centre (HQ01–HQ24)</h2>
            <p className="text-xs text-slate-500">
              Platform-wide provider routing, model fallbacks, latency health, and aggregated token usage (zero tenant PII).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { void loadAiControlData(); }}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
          Refresh AI HQ
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Providers */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
            <Server className="h-3.5 w-3.5 text-purple-600" />
            AI Providers
          </div>
          {providers.length === 0 ? (
            <p className="text-xs text-slate-500">No providers configured yet. Apply D1 migration 0035.</p>
          ) : (
            <div className="space-y-2">
              {providers.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{p.name}</div>
                    <div className="text-[11px] text-slate-500">Priority {p.priority} · Status: {p.status}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { void toggleProvider(p); }}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      p.is_enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {p.is_enabled ? "Enabled" : "Disabled"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 24h Service Health */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
            <Activity className="h-3.5 w-3.5 text-emerald-600" />
            24h Telemetry Health
          </div>
          {telemetry.length === 0 ? (
            <p className="text-xs text-slate-500">No AI request telemetry recorded in the last 24 hours.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {telemetry.map((t) => (
                <div key={t.status} className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                  <div className="text-[11px] font-semibold uppercase text-slate-500">{t.status}</div>
                  <div className="text-lg font-black text-slate-900">{t.count}</div>
                  <div className="text-[11px] text-slate-500">{t.avg_latency_ms}ms avg</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Models & Fallback Routing */}
      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
          <Cpu className="h-3.5 w-3.5 text-blue-600" />
          Configured Models &amp; Fallback Chains ({models.length})
        </div>
        {models.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500">
                  <th className="py-2 pr-3">Model</th>
                  <th className="py-2 pr-3">Provider</th>
                  <th className="py-2 pr-3">Tier</th>
                  <th className="py-2 pr-3">Fallback</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {models.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 font-semibold text-slate-900">{m.display_name}</td>
                    <td className="py-2 pr-3 font-mono text-slate-600">{m.provider_id}</td>
                    <td className="py-2 pr-3">{m.role_tier}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-500">{m.fallback_model_id || "—"}</td>
                    <td className="py-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${m.is_enabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {m.is_enabled ? "Active" : "Off"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Per-Org Usage */}
      {usage.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
            30-Day Organization Token Usage
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500">
                  <th className="py-1.5 pr-3">Organization ID</th>
                  <th className="py-1.5 pr-3">Requests</th>
                  <th className="py-1.5 pr-3">Tokens (In / Out)</th>
                  <th className="py-1.5">Est. Cost (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usage.map((u) => (
                  <tr key={u.organization_id}>
                    <td className="py-1.5 pr-3 font-mono text-slate-800">{u.organization_id}</td>
                    <td className="py-1.5 pr-3 font-semibold">{u.requests_count}</td>
                    <td className="py-1.5 pr-3">{u.tokens_in.toLocaleString()} / {u.tokens_out.toLocaleString()}</td>
                    <td className="py-1.5 font-mono">${(u.cost_usd_micros / 1_000_000).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* Prompt Policies & Announcements Summary */}
      {(prompts.length > 0 || announcements.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Prompt &amp; Safety Policies ({prompts.length})
            </div>
            {prompts.map((pt) => (
              <div key={pt.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-1.5">
                <span className="font-mono text-slate-800">{pt.feature_key} ({pt.version_tag})</span>
                <span className="text-[11px] text-slate-500">{pt.safety_policy}</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Global AI Announcements ({announcements.length})
            </div>
            {announcements.map((a) => (
              <div key={a.id} className="text-xs border-b border-slate-100 pb-1.5">
                <div className="font-semibold text-slate-800">{a.title}</div>
                <div className="text-[11px] text-slate-500">{a.message}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
