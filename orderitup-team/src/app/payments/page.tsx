"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

export default function PaymentsInvoicesPage() {
  const { state, replayWebhook } = useControlPlane();
  const [toast, setToast] = useState<string | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);

  const collected = state.invoices
    .filter((i) => i.status === "paid")
    .reduce((sum, i) => sum + i.amount, 0);
  const pending = state.invoices
    .filter((i) => i.status !== "paid")
    .reduce((sum, i) => sum + i.amount, 0);
  const failedCount = state.webhooks.filter((w) => w.status === "failed").length;

  const handleReplay = async (id: string) => {
    setReplayError(null);
    try {
      await replayWebhook(id);
      setToast(`Replayed webhook ${id} — HTTP 200 OK (State recovered & audit logged)`);
      setTimeout(() => setToast(null), 3500);
    } catch (err: any) {
      setReplayError(err?.message || `Failed to replay webhook ${id}`);
    }
  };

  return (
    <ControlPlaneShell
      title="Payments, Invoices & Webhook Recovery"
      subtitle="Track subscription billing, dunning invoices, and replay failed Razorpay / aggregator webhooks"
    >
      {replayError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
          {replayError}
        </div>
      )}
      {toast && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-900 flex items-center gap-2">
          <span className="material-symbols-outlined text-emerald-600 text-[18px]">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Collected This Cycle</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            ₹{collected.toLocaleString("en-IN")}
          </div>
          <span className="text-xs text-emerald-700 font-medium">
            Razorpay Autopay &amp; UPI Mandates
          </span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Pending / Overdue</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            ₹{pending.toLocaleString("en-IN")}
          </div>
          <span className="text-xs text-amber-700 font-medium">
            {state.invoices.filter((i) => i.status !== "paid").length} open invoices
          </span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Failed Webhooks</span>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {failedCount}
          </div>
          <span className="text-xs text-slate-500">
            {failedCount > 0 ? "Requires manual replay" : "All webhooks healthy"}
          </span>
        </div>
      </div>

      {/* Invoices Table */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Recent Invoices</h2>
          <span className="text-xs text-slate-500">{state.invoices.length} invoices</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-6">Invoice ID</th>
                <th className="py-3 px-4">Organization</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-6 text-right">Due / Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {state.invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3.5 px-6 font-mono-tech text-xs font-semibold text-slate-900">
                    {inv.id}
                  </td>
                  <td className="py-3.5 px-4 font-medium text-slate-900">
                    {inv.orgName}
                  </td>
                  <td className="py-3.5 px-4 font-mono-tech tabular-nums font-semibold text-slate-900">
                    ₹{inv.amount.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3.5 px-4">
                    {inv.status === "paid" && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Paid
                      </span>
                    )}
                    {inv.status === "pending" && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Pending
                      </span>
                    )}
                    {inv.status === "overdue" && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                        Overdue
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600">{inv.method}</td>
                  <td className="py-3.5 px-6 text-right text-xs text-slate-500 tabular-nums">
                    {inv.paidAt || `Due ${inv.dueDate}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Webhook Recovery Queue */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Webhook Delivery &amp; Recovery Queue
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspect JSON payloads, state diffs, and replay failed deliveries
            </p>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {state.webhooks.map((wh) => (
            <div
              key={wh.id}
              className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono-tech text-xs font-bold text-slate-900">
                    {wh.id}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700">
                    {wh.provider}
                  </span>
                  <span className="font-mono-tech text-xs text-slate-600">
                    {wh.eventType}
                  </span>
                  {wh.status === "failed" ? (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                      HTTP {wh.httpCode} • Failed ({wh.attempts} tries)
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      HTTP {wh.httpCode} • {wh.status}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {wh.orgName} • {wh.timestamp}
                  {wh.errorMessage && (
                    <span className="text-red-600 ml-2">— {wh.errorMessage}</span>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href={`/webhooks/inspector/?id=${encodeURIComponent(wh.id)}`}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
                >
                  Inspect Payload &amp; Diff
                </Link>
                {wh.status === "failed" && (
                  <button
                    type="button"
                    onClick={() => handleReplay(wh.id)}
                    className="px-3 py-1.5 rounded-lg bg-[#F07928] text-white text-xs font-semibold hover:brightness-95 transition-all"
                  >
                    Replay Webhook
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </ControlPlaneShell>
  );
}
