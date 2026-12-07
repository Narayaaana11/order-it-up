"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

function TenantDetailContent() {
  const searchParams = useSearchParams();
  const tenantId = searchParams.get("id") || "org_spiceroute_01";
  const { state, impersonateTenant, toggleTenantStatus } = useControlPlane();
  const [impersonating, setImpersonating] = useState(false);

  const tenant =
    state.tenants.find((t) => t.id === tenantId) || state.tenants[0];

  const handleImpersonate = () => {
    impersonateTenant(tenant.id);
    setImpersonating(true);
  };

  return (
    <ControlPlaneShell
      title={tenant.name}
      subtitle={`${tenant.id} • ${tenant.city} • D1: ${tenant.d1DatabaseId}`}
      badge={
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
            tenant.status === "active"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : tenant.status === "trial"
              ? "bg-[#F07928]/10 text-[#F07928] border-[#F07928]/20"
              : "bg-red-50 text-red-700 border-red-200"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              tenant.status === "active"
                ? "bg-emerald-500"
                : tenant.status === "trial"
                ? "bg-[#F07928]"
                : "bg-red-500"
            }`}
          />
          {tenant.plan} • {tenant.status.toUpperCase()}
        </span>
      }
      actions={
        <div className="flex items-center gap-2">
          <Link
            href="/tenants/"
            className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
          >
            ← Directory
          </Link>
          <button
            type="button"
            onClick={handleImpersonate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">
              support_agent
            </span>
            <span>Support Impersonate</span>
          </button>
        </div>
      }
    >
      {impersonating && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <span className="material-symbols-outlined text-amber-600 text-[20px]">
              visibility
            </span>
            <span>
              <strong>Audited Support Impersonation Active</strong> — Viewing{" "}
              <span className="font-semibold">{tenant.name}</span> as{" "}
              <span className="font-mono-tech">{tenant.ownerEmail}</span> (Read-only diagnostic mode logged to Audit Log).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setImpersonating(false)}
            className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold shrink-0"
          >
            End Session
          </button>
        </div>
      )}

      {/* Top KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">Monthly Recurring</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tech tabular-nums">
            ₹{tenant.mrr.toLocaleString("en-IN")}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">30-Day GMV</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tech tabular-nums">
            ₹{tenant.gmv30d.toLocaleString("en-IN")}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">30-Day Orders</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tech tabular-nums">
            {tenant.orders30d.toLocaleString("en-IN")}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs text-slate-500">Terminals Online</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tech tabular-nums">
            {tenant.onlineTerminals} / {tenant.terminals}
          </div>
        </div>
      </div>

      {/* Metadata + Modules + Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Organization Profile</h2>
          <dl className="space-y-3 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <dt className="text-slate-500">Owner</dt>
              <dd className="font-semibold text-slate-900">{tenant.ownerName}</dd>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <dt className="text-slate-500">Owner Email</dt>
              <dd className="font-mono-tech text-slate-800">{tenant.ownerEmail}</dd>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <dt className="text-slate-500">Timezone</dt>
              <dd className="font-mono-tech text-slate-800">{tenant.timezone}</dd>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <dt className="text-slate-500">D1 Database</dt>
              <dd className="font-mono-tech text-slate-800">{tenant.d1DatabaseId}</dd>
            </div>
            <div className="flex justify-between py-1.5">
              <dt className="text-slate-500">Created</dt>
              <dd className="text-slate-800">{tenant.createdAt}</dd>
            </div>
          </dl>

          <div className="pt-2">
            <h3 className="text-xs font-semibold text-slate-700 mb-2">Enabled Modules</h3>
            <div className="flex flex-wrap gap-1.5">
              {tenant.modules.map((m) => (
                <span
                  key={m}
                  className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-mono-tech text-[11px] font-medium"
                >
                  {m}
                </span>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-2">
            <Link
              href={`/configurator/?org=${encodeURIComponent(tenant.id)}`}
              className="px-3 py-2 rounded-lg bg-[#F07928]/10 text-[#F07928] text-xs font-semibold hover:bg-[#F07928]/15"
            >
              Modify Feature Quote
            </Link>
            <button
              type="button"
              onClick={() => toggleTenantStatus(tenant.id)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                tenant.status === "suspended"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  : "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
              }`}
            >
              {tenant.status === "suspended" ? "Reactivate Tenant" : "Suspend Tenant"}
            </button>
          </div>
        </section>

        {/* Terminal Fleet Table */}
        <section className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Registered POS Terminals
            </h2>
            <span className="text-xs text-slate-500">
              {tenant.terminalNodes.length} nodes
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-5">Terminal</th>
                  <th className="py-3 px-4">Branch</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Offline Queue</th>
                  <th className="py-3 px-5 text-right">Heartbeat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {tenant.terminalNodes.map((node) => (
                  <tr key={node.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5">
                      <div className="font-semibold text-slate-900 text-xs">
                        {node.name}
                      </div>
                      <div className="font-mono-tech text-[11px] text-slate-500">
                        {node.id} • {node.version}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">
                      {node.branch}
                    </td>
                    <td className="py-3.5 px-4">
                      {node.status === "online" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Online
                        </span>
                      )}
                      {node.status === "syncing" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          Syncing
                        </span>
                      )}
                      {node.status === "offline" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                          Offline
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tech text-xs tabular-nums text-slate-800">
                      {node.offlineQueue} tx
                    </td>
                    <td className="py-3.5 px-5 text-right text-xs text-slate-500">
                      {node.lastHeartbeat}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </ControlPlaneShell>
  );
}

export default function TenantDetailPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading tenant...</div>}>
      <TenantDetailContent />
    </Suspense>
  );
}
