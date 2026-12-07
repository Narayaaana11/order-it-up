"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function TenantDirectoryPage() {
  const { state } = useControlPlane();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "trial" | "suspended">("all");
  const [planFilter, setPlanFilter] = useState<string>("All");

  const filteredTenants = useMemo(() => {
    return state.tenants.filter((t) => {
      const matchesStatus = statusFilter === "all" || t.status === statusFilter;
      const matchesPlan = planFilter === "All" || t.plan === planFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q);
      return matchesStatus && matchesPlan && matchesSearch;
    });
  }, [state.tenants, statusFilter, planFilter, search]);

  return (
    <ControlPlaneShell
      title="Tenant Directory & Health"
      subtitle="Monitor active restaurant organizations, terminal heartbeats, and subscription status"
      actions={
        <Link
          href="/pilot-invitation/"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F07928] text-white text-xs font-semibold hover:brightness-95 transition-all"
        >
          <span className="material-symbols-outlined text-[16px]">add_business</span>
          <span>Provision Pilot</span>
        </Link>
      }
    >
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative w-full lg:w-80">
            <span className="material-symbols-outlined text-lg text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search organization, ID, or city..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 focus:border-[#F07928]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200/60">
              {(["all", "active", "trial", "suspended"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-all ${
                    statusFilter === st
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="pl-3 pr-8 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 focus:border-[#F07928] focus:outline-none"
            >
              <option value="All">All Plans</option>
              <option value="Enterprise">Enterprise</option>
              <option value="Growth">Growth</option>
              <option value="Starter">Starter</option>
              <option value="Trial">Trial</option>
            </select>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-5">Organization Name &amp; ID</th>
                <th className="py-3.5 px-4">Account Status</th>
                <th className="py-3.5 px-4">Plan &amp; MRR</th>
                <th className="py-3.5 px-4 text-right">Branches</th>
                <th className="py-3.5 px-4 text-right">Terminals</th>
                <th className="py-3.5 px-4">Last Terminal Seen</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredTenants.map((t) => {
                const initials = t.name
                  .split(" ")
                  .map((w) => w[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-[#F07928]/10 text-[#F07928] font-bold text-xs flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div>
                          <Link
                            href={`/tenants/detail/?id=${encodeURIComponent(t.id)}`}
                            className="font-semibold text-slate-900 hover:text-[#F07928] transition-colors"
                          >
                            {t.name}
                          </Link>
                          <div className="text-xs text-slate-500 font-mono-tech">
                            {t.id} <span className="font-sans text-slate-400">• {t.city}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      {t.status === "active" && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Active
                        </span>
                      )}
                      {t.status === "trial" && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#F07928]/10 text-[#F07928] border border-[#F07928]/20">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F07928]" />
                          Trial ({t.trialDaysLeft ?? 14}d left)
                        </span>
                      )}
                      {t.status === "suspended" && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                          Suspended
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      <div className="font-medium text-slate-900">{t.plan}</div>
                      <div className="text-xs text-slate-500 font-mono-tech tabular-nums">
                        ₹{t.mrr.toLocaleString("en-IN")}/mo
                      </div>
                    </td>
                    <td className="py-4 px-4 text-right font-semibold text-slate-800 tabular-nums">
                      {t.branches}
                    </td>
                    <td className="py-4 px-4 text-right font-semibold text-slate-800 tabular-nums">
                      {t.onlineTerminals}/{t.terminals}
                    </td>
                    <td className="py-4 px-4">
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <span className="material-symbols-outlined text-[15px]">wifi</span>
                        <span>{t.lastActive}</span>
                      </div>
                    </td>
                    <td className="py-4 px-5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Link
                          href={`/configurator/?org=${encodeURIComponent(t.id)}`}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#F07928] bg-[#F07928]/10 hover:bg-[#F07928]/15 transition-colors"
                        >
                          Configure Features
                        </Link>
                        <Link
                          href={`/tenants/detail/?id=${encodeURIComponent(t.id)}`}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
                        >
                          View
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </ControlPlaneShell>
  );
}
