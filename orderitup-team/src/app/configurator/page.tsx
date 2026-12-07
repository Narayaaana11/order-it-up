"use client";

import React, { useMemo, useState } from "react";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function ModularConfiguratorPage() {
  const { state, addAuditEntry } = useControlPlane();
  const [targetName, setTargetName] = useState(
    state.leads[0]?.restaurantName || "Spice Garden Bistro"
  );
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("yearly");
  const [outlets, setOutlets] = useState(2);
  const [discountPct, setDiscountPct] = useState(10);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([
    "offline_pos_core",
    "kds_kitchen_routing",
    "escpos_dual_print",
  ]);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const toggleModule = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const pricing = useMemo(() => {
    const basePerOutlet = state.featureFlags
      .filter((f) => selectedKeys.includes(f.key))
      .reduce((sum, f) => sum + f.monthlyAddonPrice, 0);
    const grossMonthly = basePerOutlet * Math.max(1, outlets);
    const afterDiscount = Math.round(grossMonthly * (1 - discountPct / 100));
    const yearlyTotal = afterDiscount * 10; // Yearly = 2 months free
    return { basePerOutlet, grossMonthly, afterDiscount, yearlyTotal };
  }, [state.featureFlags, selectedKeys, outlets, discountPct]);

  const handleSaveQuote = () => {
    addAuditEntry({
      actorName: state.session?.name || "Arjun Kapoor",
      actorEmail: state.session?.email || "arjun@orderitup.io",
      actorRole: state.session?.role || "Founder • Superadmin",
      action: "quote.generated",
      target: targetName,
      targetType: "quote",
      severity: "info",
      ipAddress: "103.21.124.88",
      details: `Generated ${billingCycle} quote for ${outlets} outlet(s) at ₹${
        billingCycle === "monthly"
          ? pricing.afterDiscount.toLocaleString("en-IN") + "/mo"
          : pricing.yearlyTotal.toLocaleString("en-IN") + "/yr"
      } (${discountPct}% discount).`,
      afterState: { modules: selectedKeys, outlets, billingCycle, discountPct },
    });
    setSavedNotice(
      `Quote saved for ${targetName} and recorded in Platform Audit Log.`
    );
    setTimeout(() => setSavedNotice(null), 4000);
  };

  return (
    <ControlPlaneShell
      title="Modular Feature Configurator & Quote Builder"
      subtitle="Compose custom POS bundles, apply founder discounts, and lock yearly 2-months-free quotes"
    >
      {savedNotice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-900 flex items-center gap-2">
          <span className="material-symbols-outlined text-emerald-600 text-[18px]">
            check_circle
          </span>
          <span>{savedNotice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Configuration Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Target & Parameters */}
          <section className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Account &amp; Deployment Scope
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Restaurant / Organization
                </label>
                <input
                  type="text"
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Outlets
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={outlets}
                  onChange={(e) => setOutlets(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tech tabular-nums text-slate-900 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Billing Cadence
                </label>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setBillingCycle("monthly")}
                    className={`py-2 rounded-md text-xs font-semibold transition-all ${
                      billingCycle === "monthly"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600"
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle("yearly")}
                    className={`py-2 rounded-md text-xs font-semibold transition-all ${
                      billingCycle === "yearly"
                        ? "bg-white text-[#F07928] shadow-xs"
                        : "text-slate-600"
                    }`}
                  >
                    Yearly (2 Mo Free)
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Founder Pilot Discount ({discountPct}%)
                </label>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={5}
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Number(e.target.value))}
                  className="w-full accent-[#F07928] mt-2"
                />
              </div>
            </div>
          </section>

          {/* Module Selection */}
          <section className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                2. Select POS &amp; Cloud Modules
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {selectedKeys.length} of {state.featureFlags.length} selected
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {state.featureFlags.map((flag) => {
                const active = selectedKeys.includes(flag.key);
                return (
                  <button
                    key={flag.key}
                    type="button"
                    onClick={() => toggleModule(flag.key)}
                    className={`text-left p-4 rounded-xl transition-all flex flex-col justify-between ${
                      active
                        ? "border-2 border-[#F07928] bg-[#F07928]/5"
                        : "border border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <span className="text-sm font-semibold text-slate-900">
                          {flag.name}
                        </span>
                        <span
                          className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                            active
                              ? "bg-[#F07928] text-white"
                              : "border border-slate-300 text-transparent"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[14px]">
                            check
                          </span>
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed mb-3">
                        {flag.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono-tech text-slate-400">{flag.category}</span>
                      <span className="font-mono-tech font-semibold text-slate-800">
                        ₹{flag.monthlyAddonPrice}/outlet/mo
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Live Quote Summary */}
        <aside className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-6 sticky top-24 space-y-5">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F07928]/10 text-[#F07928]">
              LIVE QUOTE SUMMARY
            </span>
            <h2 className="text-lg font-bold text-slate-900 mt-2">{targetName}</h2>
            <p className="text-xs text-slate-500">
              {outlets} {outlets === 1 ? "outlet" : "outlets"} •{" "}
              {billingCycle === "yearly" ? "Annual Prepaid (2 Mo Free)" : "Monthly"}
            </p>
          </div>

          <div className="border-t border-b border-slate-100 py-4 space-y-2.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Per-outlet bundle</span>
              <span className="font-mono-tech tabular-nums">
                ₹{pricing.basePerOutlet.toLocaleString("en-IN")}/mo
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Gross ({outlets} outlets)</span>
              <span className="font-mono-tech tabular-nums">
                ₹{pricing.grossMonthly.toLocaleString("en-IN")}/mo
              </span>
            </div>
            {discountPct > 0 && (
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>Founder Discount ({discountPct}%)</span>
                <span className="font-mono-tech tabular-nums">
                  -₹{(pricing.grossMonthly - pricing.afterDiscount).toLocaleString("en-IN")}/mo
                </span>
              </div>
            )}
          </div>

          <div>
            <span className="text-xs text-slate-500 block">
              {billingCycle === "yearly" ? "Total Annual Quote" : "Total Monthly Quote"}
            </span>
            <div className="text-3xl font-extrabold text-slate-900 font-mono-tech tabular-nums mt-1">
              ₹
              {(billingCycle === "yearly"
                ? pricing.yearlyTotal
                : pricing.afterDiscount
              ).toLocaleString("en-IN")}
              <span className="text-xs font-sans font-medium text-slate-500 ml-1">
                {billingCycle === "yearly" ? "/year" : "/month"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveQuote}
            className="w-full py-3 px-4 rounded-xl bg-[#F07928] text-white text-sm font-semibold hover:brightness-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">send</span>
            <span>Save &amp; Issue Quote</span>
          </button>
        </aside>
      </div>
    </ControlPlaneShell>
  );
}
