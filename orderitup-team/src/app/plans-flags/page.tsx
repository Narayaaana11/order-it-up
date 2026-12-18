"use client";

import React, { useState } from "react";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function GlobalPlansAndFlagsPage() {
  const { state, toggleFeatureFlag } = useControlPlane();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleToggle = async (key: string) => {
    setBusyKey(key);
    setErrorMsg(null);
    try {
      await toggleFeatureFlag(key);
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to update feature ${key}.`);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <ControlPlaneShell
      title="Global Catalog & Feature Flags"
      subtitle="Manage base subscription tiers, modular add-on pricing, and progressive feature rollouts"
    >
      {/* Plan Tiers */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {state.plans.map((plan) => (
          <div
            key={plan.id}
            className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">{plan.name}</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 tabular-nums">
                  {plan.activeOrgs} orgs
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1.5">
                <span className="text-2xl font-extrabold text-slate-900 font-mono-tech tabular-nums">
                  ₹{plan.monthlyPrice.toLocaleString("en-IN")}
                </span>
                <span className="text-xs text-slate-500">/ mo</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Includes up to {plan.includedTerminals} terminals • Yearly ₹
                {plan.yearlyPrice.toLocaleString("en-IN")}
              </p>

              <ul className="mt-5 space-y-2 text-xs text-slate-700">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[16px] text-emerald-600">
                      check_circle
                    </span>
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </section>

      {/* Feature Flags Table */}
      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Platform Feature Flags &amp; Add-on Modules
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes are persisted and recorded in the Platform Audit Log
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {state.featureFlags.map((flag) => (
            <div
              key={flag.key}
              className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="max-w-xl space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900">
                    {flag.name}
                  </span>
                  <span className="font-mono-tech text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    {flag.key}
                  </span>
                  <span className="text-[11px] font-medium text-[#F07928] bg-[#F07928]/10 px-2 py-0.5 rounded">
                    {flag.category} • ₹{flag.monthlyAddonPrice}/mo
                  </span>
                </div>
                <p className="text-xs text-slate-500">{flag.description}</p>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                <span className="text-[11px] font-medium text-slate-500">
                  {flag.enabledGlobal ? "Available in catalog" : "Disabled globally"}
                </span>

                <button
                  type="button"
                  disabled={busyKey === flag.key}
                  onClick={() => handleToggle(flag.key)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors disabled:opacity-60 ${
                    flag.enabledGlobal
                      ? "bg-emerald-600 text-white hover:bg-emerald-700"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                  }`}
                >
                  {busyKey === flag.key
                    ? "Saving..."
                    : flag.enabledGlobal
                    ? "Global ON"
                    : "Global OFF"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </ControlPlaneShell>
  );
}
