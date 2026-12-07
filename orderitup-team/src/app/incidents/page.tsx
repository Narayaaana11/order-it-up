"use client";

import React from "react";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function IncidentMonitorPage() {
  const { state, updateIncidentStatus } = useControlPlane();

  const activeCount = state.incidents.filter((i) => i.status !== "resolved").length;
  const allTerminals = state.tenants.flatMap((t) =>
    t.terminalNodes.map((n) => ({ ...n, orgName: t.name, orgId: t.id }))
  );

  return (
    <ControlPlaneShell
      title="Live Incident & Terminal Monitor"
      subtitle="Real-time POS terminal heartbeats, offline SQLite sync queues, and Swiggy/Zomato/Razorpay incident feed"
      badge={
        activeCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            {activeCount} Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            All Systems Nominal
          </span>
        )
      }
    >
      {/* Active & Recent Incidents */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Incident Feed
        </h2>
        <div className="space-y-3">
          {state.incidents.map((inc) => (
            <div
              key={inc.id}
              className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono-tech text-xs font-bold text-slate-900">
                    {inc.id}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700">
                    {inc.source}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                      inc.status === "resolved"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : inc.status === "identified"
                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                        : "bg-red-50 text-red-700 border border-red-200"
                    }`}
                  >
                    {inc.status}
                  </span>
                  <span className="text-xs text-slate-400">
                    {inc.affectedOrgs} org(s) • {inc.startedAt}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">{inc.title}</h3>
                <p className="text-xs text-slate-600">{inc.summary}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {inc.status === "investigating" && (
                  <button
                    type="button"
                    onClick={() => updateIncidentStatus(inc.id, "identified")}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100"
                  >
                    Mark Identified
                  </button>
                )}
                {inc.status !== "resolved" && (
                  <button
                    type="button"
                    onClick={() => updateIncidentStatus(inc.id, "resolved")}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    Resolve Incident
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Fleet Heartbeat Table */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Terminal Fleet Telemetry ({allTerminals.length} nodes)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-6">Terminal ID &amp; Name</th>
                <th className="py-3 px-4">Organization</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Offline Queue</th>
                <th className="py-3 px-6 text-right">Last Heartbeat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {allTerminals.map((node) => (
                <tr key={node.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-6">
                    <div className="font-semibold text-xs text-slate-900">
                      {node.name}
                    </div>
                    <div className="font-mono-tech text-[11px] text-slate-500">
                      {node.id} • {node.version}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-700">
                    {node.orgName} ({node.branch})
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                        node.status === "online"
                          ? "bg-emerald-50 text-emerald-700"
                          : node.status === "syncing"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {node.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tech text-xs tabular-nums text-slate-800">
                    {node.offlineQueue} tx
                  </td>
                  <td className="py-3.5 px-6 text-right text-xs text-slate-500">
                    {node.lastHeartbeat}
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
