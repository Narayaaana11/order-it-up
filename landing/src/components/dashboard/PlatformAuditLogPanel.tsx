"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Code2, RefreshCw, Search, ShieldCheck, X } from "lucide-react";

type AuditLogEntry = {
  id: string;
  actor_email: string;
  action: string;
  organization_id?: string | null;
  organization_name?: string | null;
  reason?: string | null;
  before_json?: string | null;
  after_json?: string | null;
  created_at: string;
};

const PAGE_SIZE = 25;

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "—"
    : parsed.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function actionBadgeClass(action: string): string {
  if (action.includes("subscription")) return "bg-indigo-50 text-indigo-800 ring-indigo-200";
  if (action.includes("account_status")) return "bg-rose-50 text-rose-800 ring-rose-200";
  if (action.includes("pilot")) return "bg-orange-50 text-orange-800 ring-orange-200";
  if (action.includes("webhook")) return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function summarizeJson(raw?: string | null): string {
  if (!raw) return "—";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const entries = Object.entries(parsed).slice(0, 3);
    if (!entries.length) return "{}";
    return entries.map(([k, v]) => `${k}: ${typeof v === "object" ? "…" : String(v)}`).join(" · ");
  } catch {
    return raw.slice(0, 60);
  }
}

export default function PlatformAuditLogPanel({
  apiBase,
  token,
  onSessionExpired,
}: {
  apiBase: string;
  token: string;
  onSessionExpired: () => void;
}) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [inspected, setInspected] = useState<AuditLogEntry | null>(null);

  const prettyJson = (raw?: string | null) => {
    if (!raw) return "null";
    try { return JSON.stringify(JSON.parse(raw), null, 2); }
    catch { return raw; }
  };

  const loadLogs = useCallback(async () => {
    setBusy(true);
    setError("");
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (query) params.set("q", query);
    if (actionFilter) params.set("action", actionFilter);

    try {
      const response = await fetch(`${apiBase}/api/platform-admin/audit-logs?${params.toString()}`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        credentials: "omit",
        cache: "no-store",
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      const data = (await response.json().catch(() => ({}))) as {
        logs?: AuditLogEntry[];
        pagination?: { total: number };
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || `Failed to load audit logs (${response.status})`);
      }
      setLogs(data.logs || []);
      setTotal(data.pagination?.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load platform audit logs.");
    } finally {
      setBusy(false);
    }
  }, [actionFilter, apiBase, offset, onSessionExpired, query, token]);

  useEffect(() => {
    const handle = window.setTimeout(() => { void loadLogs(); }, 0);
    return () => window.clearTimeout(handle);
  }, [loadLogs]);

  const applySearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOffset(0);
    setQuery(queryInput.trim());
  };

  return (
    <section className="space-y-4" aria-labelledby="audit-log-heading">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="audit-log-heading" className="text-lg font-extrabold text-slate-950">
              Platform Audit Log
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <ShieldCheck className="h-3 w-3" /> Immutable D1 Trail
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Every subscription, feature override, account status, and pilot review action recorded in D1 · {total.toLocaleString("en-IN")} events
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={busy}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Refresh
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <form onSubmit={applySearch} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
          <label className="relative block">
            <span className="sr-only">Search audit logs</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Search actor email, organization, or audit reason"
              className="min-h-10 w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </label>
          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(event) => { setOffset(0); setActionFilter(event.target.value); }}
            className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Actions</option>
            <option value="tenant.subscription.changed">Subscription Changed</option>
            <option value="tenant.account_status.changed">Account Status Changed</option>
            <option value="pilot_request.updated">Pilot Request Updated</option>
            <option value="pilot_invitation.created">Pilot Invitation Created</option>
            <option value="billing.webhook.retried">Webhook Retried</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="min-h-10 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            Search
          </button>
        </form>

        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-3">Timestamp</th>
                <th className="px-3 py-3">Actor</th>
                <th className="px-3 py-3">Action</th>
                <th className="px-3 py-3">Organization</th>
                <th className="px-3 py-3">Reason</th>
                <th className="px-3 py-3">Change Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-600">
                    {formatDateTime(entry.created_at)}
                  </td>
                  <td className="px-3 py-3 text-xs font-medium text-slate-800">{entry.actor_email}</td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset ${actionBadgeClass(entry.action)}`}>
                      {entry.action}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {entry.organization_name ? (
                      <span className="font-semibold text-slate-900">{entry.organization_name}</span>
                    ) : entry.organization_id ? (
                      <span className="font-mono text-slate-500">{entry.organization_id}</span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="max-w-xs px-3 py-3 text-xs text-slate-700">{entry.reason || "—"}</td>
                  <td className="max-w-xs px-3 py-3 font-mono text-[11px] text-slate-500">
                    <button
                      type="button"
                      onClick={() => setInspected(entry)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    >
                      <Code2 className="h-3 w-3 shrink-0" />
                      <span className="max-w-[180px] truncate">{summarizeJson(entry.after_json)}</span>
                    </button>
                  </td>
                </tr>
              ))}
              {!logs.length && !busy && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                    No audit log entries match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>{total ? `${offset + 1}–${Math.min(offset + logs.length, total)} of ${total}` : "0 events"}</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={offset === 0 || busy}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= total || busy}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {inspected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-diff-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setInspected(null); }}
        >
          <section className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-orange-600">Audit Diff Inspector</p>
                <h3 id="audit-diff-title" className="mt-0.5 font-mono text-base font-bold text-slate-950">{inspected.action}</h3>
                <p className="mt-0.5 text-xs text-slate-500">{inspected.actor_email} · {formatDateTime(inspected.created_at)}</p>
              </div>
              <button type="button" onClick={() => setInspected(null)} aria-label="Close diff inspector" className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50">
                <X className="h-4 w-4" />
              </button>
            </div>
            {inspected.reason && (
              <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <strong className="block text-[11px] uppercase tracking-wider text-slate-500">Audit Reason</strong>
                {inspected.reason}
              </p>
            )}
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <p className="mb-1.5 font-mono text-xs font-bold uppercase tracking-wider text-slate-500">Before</p>
                <pre className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-xs text-slate-100">
                  {prettyJson(inspected.before_json)}
                </pre>
              </div>
              <div>
                <p className="mb-1.5 font-mono text-xs font-bold uppercase tracking-wider text-emerald-700">After</p>
                <pre className="max-h-72 overflow-auto rounded-xl border border-emerald-200 bg-slate-950 p-3 font-mono text-xs text-emerald-300">
                  {prettyJson(inspected.after_json)}
                </pre>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
