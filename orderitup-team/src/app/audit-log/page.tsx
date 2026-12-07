"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function PlatformAuditLogPage() {
  const { state } = useControlPlane();
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"all" | "info" | "warning" | "critical">("all");

  const filteredLogs = useMemo(() => {
    return state.auditLogs.filter((entry) => {
      const matchesSeverity =
        severityFilter === "all" || entry.severity === severityFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        entry.action.toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q) ||
        entry.target.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q);
      return matchesSeverity && matchesSearch;
    });
  }, [state.auditLogs, severityFilter, search]);

  return (
    <ControlPlaneShell
      title="Platform Audit Log"
      subtitle="Immutable cryptographic trail of all administrative, RBAC, webhook, and impersonation events"
      badge={
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono-tech font-semibold bg-slate-100 text-slate-700 border border-slate-200">
          D1 APPEND-ONLY
        </span>
      }
    >
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="relative w-full sm:w-80">
            <span className="material-symbols-outlined text-lg text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by actor, action, or target..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 focus:border-[#F07928]"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200/60">
            {(["all", "info", "warning", "critical"] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-all ${
                  severityFilter === sev
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-5">Timestamp</th>
                <th className="py-3.5 px-4">Actor</th>
                <th className="py-3.5 px-4">Action</th>
                <th className="py-3.5 px-4">Target &amp; Details</th>
                <th className="py-3.5 px-4">Severity</th>
                <th className="py-3.5 px-5 text-right">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-5 font-mono-tech text-xs text-slate-500 whitespace-nowrap">
                    {log.timestamp}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="text-xs font-semibold text-slate-900">
                      {log.actorName}
                    </div>
                    <div className="text-[11px] text-slate-500">{log.actorRole}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-mono-tech text-xs font-semibold text-slate-800 bg-slate-100 px-2 py-1 rounded">
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 max-w-md">
                    <div className="text-xs font-semibold text-slate-900">
                      {log.target}
                    </div>
                    <div className="text-xs text-slate-500 truncate">{log.details}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    {log.severity === "critical" && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                        Critical
                      </span>
                    )}
                    {log.severity === "warning" && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Warning
                      </span>
                    )}
                    {log.severity === "info" && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        Info
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <Link
                      href={`/webhooks/inspector/?audit=${encodeURIComponent(log.id)}`}
                      className="text-xs font-semibold text-[#F07928] hover:underline"
                    >
                      Inspect
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </ControlPlaneShell>
  );
}
