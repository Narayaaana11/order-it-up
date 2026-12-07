"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, Save, Sliders } from "lucide-react";

type CatalogFeature = {
  key: string;
  name: string;
  description: string;
  category: string;
  monthlyPriceMinor: number;
  yearlyPriceMinor?: number;
  isActive?: boolean;
};

export default function FeatureCatalogManagerPanel({
  apiBase,
  token,
  onSessionExpired,
}: {
  apiBase: string;
  token: string;
  onSessionExpired: () => void;
}) {
  const [features, setFeatures] = useState<CatalogFeature[]>([]);
  const [baseMonthlyMinor, setBaseMonthlyMinor] = useState(49900);
  const [annualMonths, setAnnualMonths] = useState(10);
  const [dataSource, setDataSource] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [priceInr, setPriceInr] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCatalog = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${apiBase}/api/platform-admin/feature-catalog`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        credentials: "omit",
        cache: "no-store",
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      const data = (await response.json().catch(() => ({}))) as {
        features?: CatalogFeature[];
        base_monthly_minor?: number;
        annual_billing_months?: number;
        data_source?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "Could not load feature catalog.");
      setFeatures(data.features || []);
      if (typeof data.base_monthly_minor === "number") setBaseMonthlyMinor(data.base_monthly_minor);
      if (typeof data.annual_billing_months === "number") setAnnualMonths(data.annual_billing_months);
      setDataSource(data.data_source || "cloudflare_d1");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load feature catalog.");
    } finally {
      setBusy(false);
    }
  }, [apiBase, onSessionExpired, token]);

  useEffect(() => {
    const handle = window.setTimeout(() => { void loadCatalog(); }, 0);
    return () => window.clearTimeout(handle);
  }, [loadCatalog]);

  const startEdit = (item: CatalogFeature) => {
    setEditingKey(item.key);
    setPriceInr(String(Math.round(item.monthlyPriceMinor / 100)));
    setIsActive(item.isActive !== false);
    setReason("");
    setError("");
    setNotice("");
  };

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingKey) return;
    if (reason.trim().length < 10) {
      setError("Enter an audit reason of at least 10 characters.");
      return;
    }
    const monthlyMinor = Math.round(Number(priceInr) * 100);
    if (!Number.isFinite(monthlyMinor) || monthlyMinor < 0) {
      setError("Enter a valid non-negative INR monthly price.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${apiBase}/api/platform-admin/feature-catalog/${encodeURIComponent(editingKey)}`, {
        method: "PATCH",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "omit",
        body: JSON.stringify({
          monthly_price_minor: monthlyMinor,
          is_active: isActive,
          reason: reason.trim(),
        }),
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Failed to update feature catalog item.");
      setNotice(`Updated ${editingKey} pricing & availability in D1.`);
      setEditingKey(null);
      await loadCatalog();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update feature.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4" aria-labelledby="feature-catalog-heading">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="feature-catalog-heading" className="text-lg font-extrabold text-slate-950">
              Global Feature Catalog &amp; Pricing
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <CheckCircle2 className="h-3 w-3" /> Core POS + Free Bill UPI QR: ₹{baseMonthlyMinor / 100}/mo
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Configure default monthly add-on pricing and annual ({annualMonths}× monthly = 2 months free) multipliers · Source: {dataSource || "D1"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadCatalog()}
          disabled={busy}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Refresh
        </button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {features.map((item) => {
          const monthlyInr = item.monthlyPriceMinor / 100;
          const yearlyInr = (item.yearlyPriceMinor ?? item.monthlyPriceMinor * annualMonths) / 100;
          const isEditing = editingKey === item.key;
          return (
            <article key={item.key} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-950">{item.name}</h3>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${item.isActive !== false ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {item.isActive !== false ? "Active" : "Disabled"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">{item.key} · {item.category}</p>
                  <p className="mt-1.5 text-xs text-slate-600">{item.description}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-sm font-extrabold text-slate-950">₹{monthlyInr}/mo</p>
                  <p className="font-mono text-[11px] text-orange-700">₹{yearlyInr}/yr</p>
                </div>
              </div>

              {isEditing ? (
                <form onSubmit={saveEdit} className="mt-4 space-y-2.5 border-t border-slate-100 pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs font-semibold text-slate-700">Monthly Price (INR)
                      <input type="number" min={0} step={1} required value={priceInr} onChange={(e) => setPriceInr(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="flex items-center gap-2 self-end pb-2 text-xs font-semibold text-slate-700">
                      <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 accent-[#F07928]" />
                      Available for quotes
                    </label>
                  </div>
                  <label className="block text-xs font-semibold text-slate-700">Audit Reason
                    <input type="text" minLength={10} maxLength={500} required placeholder="Reason for updating default price" value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-[#F07928] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#EA580C] disabled:opacity-50">
                      <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save"}
                    </button>
                    <button type="button" onClick={() => setEditingKey(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-3 flex justify-end border-t border-slate-100 pt-2.5">
                  <button type="button" onClick={() => startEdit(item)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Sliders className="h-3 w-3" /> Edit Price / Status
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
