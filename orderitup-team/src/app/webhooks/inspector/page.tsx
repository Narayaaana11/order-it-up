"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { useControlPlane } from "@/lib/control-plane-store";

function WebhookInspectorContent() {
  const searchParams = useSearchParams();
  const webhookIdParam = searchParams.get("id");
  const { state, replayWebhook } = useControlPlane();

  const [selectedId, setSelectedId] = useState(
    webhookIdParam || state.webhooks[0]?.id || ""
  );
  const [replayedNotice, setReplayedNotice] = useState<string | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replaying, setReplaying] = useState(false);

  const selected =
    state.webhooks.find((w) => w.id === selectedId) || state.webhooks[0];

  const handleReplay = async () => {
    if (!selected || replaying) return;
    setReplaying(true);
    setReplayError(null);
    try {
      await replayWebhook(selected.id);
      setReplayedNotice(`Replayed ${selected.id} -> HTTP 200 OK`);
      setTimeout(() => setReplayedNotice(null), 3500);
    } catch (err: any) {
      setReplayError(err?.message || `Failed to replay webhook ${selected.id}`);
    } finally {
      setReplaying(false);
    }
  };

  return (
    <ControlPlaneShell
      title="Webhook Payload & Audit Diff Inspector"
      subtitle="Inspect raw JSON payloads, compare before/after D1 state diffs, and replay failed deliveries"
      actions={
        <div className="flex items-center gap-2">
          <Link
            href="/payments/"
            className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
          >
            ← Payments &amp; Webhooks
          </Link>
          {selected?.status === "failed" && (
            <button
              type="button"
              onClick={handleReplay}
              className="px-3.5 py-2 rounded-lg bg-[#F07928] text-white text-xs font-semibold hover:brightness-95"
            >
              Replay Event
            </button>
          )}
        </div>
      }
    >
      {replayError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
          {replayError}
        </div>
      )}
      {replayedNotice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-900">
          {replayedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Event Selector List */}
        <aside className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
            Recent Webhook Events
          </div>
          <div className="divide-y divide-slate-100">
            {state.webhooks.map((wh) => {
              const active = selected?.id === wh.id;
              return (
                <button
                  key={wh.id}
                  type="button"
                  onClick={() => setSelectedId(wh.id)}
                  className={`w-full text-left p-4 transition-colors ${
                    active ? "bg-[#F07928]/5 border-l-4 border-[#F07928]" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tech text-xs font-bold text-slate-900">
                      {wh.id}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        wh.status === "failed"
                          ? "bg-red-50 text-red-700"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {wh.httpCode}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-700 mt-1">
                    {wh.provider} • {wh.eventType}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{wh.orgName}</div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Payload & State Diff */}
        {selected && (
          <div className="lg:col-span-8 space-y-6">
            <section className="bg-white rounded-xl border border-slate-200 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Raw Webhook Payload ({selected.provider})
                  </h2>
                  <p className="text-xs text-slate-500 font-mono-tech mt-0.5">
                    {selected.eventType} • {selected.timestamp}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    selected.status === "failed"
                      ? "bg-red-50 text-red-700 border border-red-200"
                      : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  }`}
                >
                  {selected.status.toUpperCase()} (HTTP {selected.httpCode})
                </span>
              </div>
              <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tech overflow-x-auto leading-relaxed">
                {JSON.stringify(selected.payload, null, 2)}
              </pre>
            </section>

            <section className="bg-white rounded-xl border border-slate-200 p-6">
              <h2 className="text-sm font-semibold text-slate-900 mb-4">
                D1 State Diff (Before vs. After)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-red-200 bg-red-50/40 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-red-700 mb-2">
                    Before State
                  </div>
                  <pre className="text-xs font-mono-tech text-slate-800 overflow-x-auto">
                    {JSON.stringify(selected.diffBefore, null, 2)}
                  </pre>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-2">
                    Target / After State
                  </div>
                  <pre className="text-xs font-mono-tech text-slate-800 overflow-x-auto">
                    {JSON.stringify(selected.diffAfter, null, 2)}
                  </pre>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </ControlPlaneShell>
  );
}

export default function WebhookInspectorPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading inspector...</div>}>
      <WebhookInspectorContent />
    </Suspense>
  );
}
