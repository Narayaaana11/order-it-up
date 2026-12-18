"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function ExecutiveOverviewPage() {
  const { state, refreshAll } = useControlPlane();
  const [refreshing, setRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState("Live D1");

  const totalOrgs = state.overview.totalOrgs;
  const activeOrgs = state.overview.activeOrgs;
  const trialOrgs = state.overview.trialOrgs;
  const expiringTrials = state.overview.expiringTrials7d;
  const newPilots = state.overview.newPilotRequests;
  const totalBranches = state.overview.totalBranches;
  const totalTerminals = state.overview.totalTerminals;
  const onlineTerminals = state.terminals.filter((t) => t.status === "online").length;
  const totalOrders = state.overview.orders30d;
  const totalMrr = state.overview.mrrInr;
  const totalGmv = state.overview.gmvInr;
  const dailySeries = state.overview.dailyGmvSeries;
  const maxDailyGmv = Math.max(1, ...dailySeries.map((d) => d.gmv));
  const mrrByPlan = state.overview.mrrByPlan;
  const totalPlanMrr = Math.max(1, mrrByPlan.reduce((s, p) => s + p.amountInr, 0));

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
      const now = new Date();
      setLastSynced(
        `Synced at ${now.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })}`
      );
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <ControlPlaneShell
      title="Platform Operations • D1-Backed Control Plane"
      badge={
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          D1 Healthy
        </span>
      }
      actions={
        <>
          <span className="hidden md:inline text-xs text-slate-500 tabular-nums">
            {lastSynced}
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-95 text-xs font-semibold shadow-2xs transition-all"
          >
            <span
              className={`material-symbols-outlined text-[16px] ${
                refreshing ? "animate-spin" : ""
              }`}
            >
              refresh
            </span>
            <span>Refresh</span>
          </button>
        </>
      }
    >
      {/* 5-Column KPI Metric Cards */}
      <section aria-label="Key Platform Metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Organizations</span>
            <span className="material-symbols-outlined text-[18px] text-slate-400">
              corporate_fare
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{totalOrgs}</span>
            <span className="inline-flex items-center text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded tabular-nums">
              {activeOrgs} active
            </span>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Trials</span>
            <span className="material-symbols-outlined text-[18px] text-slate-400">
              hourglass_top
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{trialOrgs}</span>
            <span className="inline-flex items-center text-[11px] font-semibold text-[#F07928] bg-[#F07928]/10 px-1.5 py-0.5 rounded tabular-nums">
              {expiringTrials} expiring
            </span>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Branches</span>
            <span className="material-symbols-outlined text-[18px] text-slate-400">store</span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{totalBranches}</span>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              {(totalBranches / Math.max(1, totalOrgs)).toFixed(2)} / org
            </span>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Terminals</span>
            <span className="material-symbols-outlined text-[18px] text-slate-400">
              point_of_sale
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {totalTerminals}
            </span>
            <span className="inline-flex items-center text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
              {onlineTerminals} online
            </span>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-col justify-between hover:border-slate-300 transition-colors sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">30-Day Orders</span>
            <span className="material-symbols-outlined text-[18px] text-slate-400">
              shopping_bag
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {totalOrders.toLocaleString("en-IN")}
            </span>
            <span className="inline-flex items-center text-[11px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded tabular-nums">
              {newPilots} new pilots
            </span>
          </div>
        </div>
      </section>

      {/* Two Side-by-Side Revenue Cards */}
      <section aria-label="Revenue Analytics" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Recurring Revenue */}
        <div className="bg-white rounded-lg border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Monthly Recurring Revenue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Grouped by INR • Active paid subscriptions
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold">
                D1 Live
              </span>
            </div>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
                ₹{totalMrr.toLocaleString("en-IN")}
              </span>
              <span className="text-xs font-medium text-slate-500">INR / month</span>
            </div>
          </div>

          <div className="mt-6 space-y-3.5">
            {mrrByPlan.length > 0 ? (
              mrrByPlan.map((plan) => {
                const pct = Math.round((plan.amountInr / totalPlanMrr) * 100);
                return (
                  <div key={plan.planCode}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-700 capitalize">{plan.planCode} Plan</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        ₹{plan.amountInr.toLocaleString("en-IN")}{" "}
                        <span className="text-slate-400 font-normal">({pct}%)</span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-[#F07928] rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-slate-400 py-4 text-center">
                No active paid subscriptions in D1 yet.
              </p>
            )}
          </div>
        </div>

        {/* GMV Last 30 Days */}
        <div className="bg-white rounded-lg border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">GMV • Last 30 Days</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gross Merchandise Value across {totalTerminals} terminals
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold">
                {dailySeries.length} active days
              </span>
            </div>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
                ₹{totalGmv.toLocaleString("en-IN")}
              </span>
              <span className="text-xs font-medium text-slate-500">
                Avg ₹{Math.round(totalGmv / 30).toLocaleString("en-IN")} / day
              </span>
            </div>
          </div>

          <div className="mt-6">
            {dailySeries.length > 0 ? (
              <div className="flex items-end justify-between gap-1.5 h-28 pt-4 border-b border-slate-100 pb-2">
                {dailySeries.slice(-14).map((bar, idx, arr) => {
                  const pct = Math.max(8, Math.round((bar.gmv / maxDailyGmv) * 100));
                  return (
                    <div
                      key={bar.day}
                      title={`${bar.day}: ₹${bar.gmv.toLocaleString("en-IN")} (${bar.orders} orders)`}
                      style={{ height: `${pct}%` }}
                      className={`flex-1 rounded-t transition-colors ${
                        idx === arr.length - 1
                          ? "bg-[#F07928]"
                          : "bg-[#F07928]/35 hover:bg-[#F07928]/70"
                      }`}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="h-28 flex items-center justify-center border-b border-slate-100 text-xs text-slate-400">
                No synced orders in the last 30 days.
              </div>
            )}
            <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 tabular-nums">
              <span>30 days ago</span>
              <span>15 days ago</span>
              <span>Today</span>
            </div>
          </div>
        </div>
      </section>

      {/* Recent Organizations Table */}
      <section className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent Organizations</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest tenant activity and provisioning status
            </p>
          </div>
          <Link
            href="/tenants/"
            className="text-xs font-semibold text-[#F07928] hover:text-[#F07928]/80 transition-colors"
          >
            View all {totalOrgs} →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-6">Organization</th>
                <th className="py-3 px-4">Plan / Status</th>
                <th className="py-3 px-4">Branches / Terminals</th>
                <th className="py-3 px-6 text-right">Last Active / Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {state.tenants.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3.5 px-6">
                    <Link
                      href={`/tenants/detail/?id=${encodeURIComponent(t.id)}`}
                      className="font-semibold text-slate-900 hover:text-[#F07928] transition-colors"
                    >
                      {t.name}
                    </Link>
                    <div className="text-xs text-slate-500 font-mono-tech">
                      {t.id} <span className="font-sans">• {t.city}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    {t.status === "trial" ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#F07928]/10 text-[#F07928] border border-[#F07928]/20">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F07928]" />
                        Trial • {t.trialDaysLeft ?? 14} days left
                      </span>
                    ) : t.status === "suspended" ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        {t.plan} • Suspended
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {t.plan} • Active
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 tabular-nums text-slate-700">
                    {t.branches} {t.branches === 1 ? "branch" : "branches"}{" "}
                    <span className="text-slate-300 mx-1">/</span> {t.terminals}{" "}
                    {t.terminals === 1 ? "terminal" : "terminals"}
                  </td>
                  <td className="py-3.5 px-6 text-right text-xs text-slate-500 tabular-nums">
                    {t.lastActive}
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
