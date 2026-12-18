"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { Lead, LeadStage, useControlPlane } from "@/lib/control-plane-store";

const STAGES: { key: LeadStage | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "new", label: "New" },
  { key: "qualified", label: "Reviewing" },
  { key: "quote_sent", label: "Contacted / Quote Sent" },
  { key: "pilot_approved", label: "Approved" },
  { key: "converted", label: "Converted" },
  { key: "declined", label: "Declined" },
  { key: "closed", label: "Closed" },
];

function stageBadge(stage: LeadStage) {
  switch (stage) {
    case "new":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "qualified":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "quote_sent":
      return "bg-purple-50 text-purple-700 border-purple-200";
    case "pilot_approved":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "converted":
      return "bg-teal-50 text-teal-700 border-teal-200";
    case "declined":
      return "bg-red-50 text-red-700 border-red-200";
    case "closed":
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

function stageLabel(stage: LeadStage) {
  return STAGES.find((s) => s.key === stage)?.label || stage;
}

export default function LeadsCrmPipelinePage() {
  const { state, updateLeadStage, generateLeadInvitation, revokeLeadInvitation } = useControlPlane();
  const [filterStage, setFilterStage] = useState<LeadStage | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState<string>(
    state.leads[0]?.id || ""
  );
  const [auditReason, setAuditReason] = useState(
    "Verified restaurant details and outlet count; updating pilot pipeline stage."
  );
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredLeads = useMemo(() => {
    return state.leads.filter((lead) => {
      const matchesStage = filterStage === "all" || lead.stage === filterStage;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        lead.restaurantName.toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.ownerName.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q);
      return matchesStage && matchesSearch;
    });
  }, [state.leads, filterStage, search]);

  const activeLead: Lead | undefined =
    state.leads.find((l) => l.id === selectedLeadId) || filteredLeads[0];

  const handleStageChange = async (stage: LeadStage) => {
    if (!activeLead || busyAction) return;
    if (auditReason.trim().length < 10) {
      setErrorMsg("Audit reason must be at least 10 characters.");
      return;
    }
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const res = await updateLeadStage(
        activeLead.id,
        stage,
        auditReason.trim(),
        notesDraft !== null ? notesDraft : undefined
      );
      setNotesDraft(null);
      setToast(
        res.inviteToken
          ? `Approved ${activeLead.restaurantName} & generated one-time invite link.`
          : `Updated ${activeLead.restaurantName} to ${stageLabel(stage)} (Audit logged).`
      );
      setTimeout(() => setToast(null), 4000);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update lead stage.");
    } finally {
      setBusyAction(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!activeLead || busyAction) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      await generateLeadInvitation(activeLead.id);
      setToast(`Generated fresh 7-day invitation link for ${activeLead.restaurantName}.`);
      setTimeout(() => setToast(null), 4000);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to generate pilot invitation.");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeInvite = async () => {
    if (!activeLead || busyAction) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      await revokeLeadInvitation(activeLead.id);
      setToast(`Revoked active invitation for ${activeLead.restaurantName}.`);
      setTimeout(() => setToast(null), 4000);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to revoke invitation.");
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyInvite = async (token: string) => {
    const url = `${window.location.origin}/pilot-invitation/?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast("Copied pilot invitation URL to clipboard.");
      setTimeout(() => setToast(null), 3000);
    } catch {
      setToast(`Invitation URL: ${url}`);
    }
  };

  return (
    <ControlPlaneShell
      title="Leads & Pilot Requests CRM Pipeline"
      subtitle="Qualify inbound restaurant POS requests, issue modular quotes, and approve pilot invitations"
      actions={
        <Link
          href="/request-access/"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F07928] text-white text-xs font-semibold hover:brightness-95 transition-all"
        >
          <span className="material-symbols-outlined text-[16px]">add</span>
          <span>New Intake Form</span>
        </Link>
      }
    >
      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700 hover:text-red-950">
            Dismiss
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-900 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="material-symbols-outlined text-emerald-600 text-[18px]">
              check_circle
            </span>
            {toast}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-emerald-700 hover:text-emerald-950"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Pills + Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {STAGES.map((s) => {
            const count =
              s.key === "all"
                ? state.leads.length
                : state.leads.filter((l) => l.stage === s.key).length;
            const active = filterStage === s.key;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setFilterStage(s.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                  active
                    ? "bg-[#F07928] text-white shadow-2xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {s.label} <span className="ml-1 opacity-80 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <span className="material-symbols-outlined text-lg text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search leads, restaurants, cities..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 focus:border-[#F07928] text-slate-900 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Split Pane: Lead List & Review Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Incoming Restaurant Pilot Requests
            </h2>
            <span className="text-xs text-slate-400 font-medium tabular-nums">
              Showing {filteredLeads.length} of {state.leads.length}
            </span>
          </div>

          <div className="space-y-3">
            {filteredLeads.map((lead) => {
              const selected = activeLead?.id === lead.id;
              return (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => setSelectedLeadId(lead.id)}
                  className={`w-full text-left p-4 rounded-xl bg-white transition-all ${
                    selected
                      ? "border-2 border-[#F07928] ring-2 ring-[#F07928]/10 shadow-sm"
                      : "border border-slate-200 hover:border-slate-300 shadow-2xs"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {lead.restaurantName}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lead.outlets !== null
                          ? `${lead.outlets} ${lead.outlets === 1 ? "outlet" : "outlets"}`
                          : "Outlets N/A"}{" "}
                        • {lead.city}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0 ${stageBadge(
                        lead.stage
                      )}`}
                    >
                      {stageLabel(lead.stage)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-100">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-sm">schedule</span>
                      {lead.createdAt}
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        selected ? "text-[#F07928]" : "text-slate-600"
                      }`}
                    >
                      {lead.estimatedMrr !== null
                        ? `₹${lead.estimatedMrr.toLocaleString("en-IN")}/mo`
                        : "Est. N/A"}
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredLeads.length === 0 && (
              <div className="p-8 text-center bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
                No leads match the current filter.
              </div>
            )}
          </div>
        </section>

        {/* Right Detail Panel */}
        <section className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
          {activeLead ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                      {activeLead.restaurantName}
                    </h2>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${stageBadge(
                        activeLead.stage
                      )}`}
                    >
                      {stageLabel(activeLead.stage)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-2.5 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-base text-slate-400">
                        person
                      </span>
                      {activeLead.ownerName}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-base text-slate-400">
                        mail
                      </span>
                      {activeLead.email}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-base text-slate-400">
                        call
                      </span>
                      {activeLead.phone}
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 shrink-0 tabular-nums">
                  <span className="font-semibold text-slate-700">
                    {activeLead.outlets !== null ? `${activeLead.outlets} outlets` : "Outlets N/A"}
                  </span>{" "}
                  • {activeLead.city}, {activeLead.country}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  Requested Modules
                </h3>
                <div className="flex flex-wrap gap-2">
                  {activeLead.modules.map((mod) => (
                    <span
                      key={mod}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F07928]/10 text-[#F07928] border border-[#F07928]/20 font-mono-tech"
                    >
                      {mod}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-4 pt-2">
                <div>
                  <label
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                    htmlFor="reviewStatus"
                  >
                    Pipeline Stage
                  </label>
                  <select
                    id="reviewStatus"
                    disabled={busyAction}
                    value={activeLead.stage}
                    onChange={(e) => handleStageChange(e.target.value as LeadStage)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none bg-white disabled:opacity-60"
                  >
                    <option value="new">New</option>
                    <option value="qualified">Reviewing / Qualified</option>
                    <option value="quote_sent">Contacted / Quote Sent</option>
                    <option value="pilot_approved">Approved for Pilot</option>
                    <option value="declined">Declined</option>
                    <option value="closed">Closed / Converted</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5" htmlFor="leadNotes">
                    Internal Notes
                  </label>
                  <textarea
                    id="leadNotes"
                    rows={2}
                    value={notesDraft !== null ? notesDraft : activeLead.notes}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Add internal review notes..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 focus:border-[#F07928] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                    htmlFor="auditReason"
                  >
                    Audit Reason
                  </label>
                  <textarea
                    id="auditReason"
                    rows={2}
                    value={auditReason}
                    onChange={(e) => setAuditReason(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleStageChange("pilot_approved")}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#F07928] text-white text-xs font-semibold hover:brightness-95 transition-all disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      mark_email_read
                    </span>
                    <span>{busyAction ? "Working..." : "Approve & Issue Pilot Invite"}</span>
                  </button>
                  {activeLead.stage === "pilot_approved" && !activeLead.provisionedOrgId && (
                    <>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleGenerateInvite}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[16px]">refresh</span>
                        <span>{activeLead.invitationStatus === "active" ? "Regenerate Link" : "Generate Link"}</span>
                      </button>
                      {activeLead.invitationStatus === "active" && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={handleRevokeInvite}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-100 disabled:opacity-60"
                        >
                          <span>Revoke Invite</span>
                        </button>
                      )}
                    </>
                  )}
                  <Link
                    href={`/configurator/?lead=${encodeURIComponent(activeLead.id)}`}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-all"
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      request_quote
                    </span>
                    <span>Build Modular Quote</span>
                  </Link>
                </div>

                {(activeLead.inviteToken || activeLead.invitationStatus || activeLead.provisionedOrgId) && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700">
                        Pilot Invitation Status:{" "}
                        <span className="uppercase font-mono-tech text-slate-900">
                          {activeLead.invitationStatus || (activeLead.inviteToken ? "active" : "none")}
                        </span>
                      </span>
                      {activeLead.invitationExpiresAt && (
                        <span className="text-slate-500">
                          Expires {new Date(activeLead.invitationExpiresAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                    {activeLead.provisionedOrgId && (
                      <div className="text-xs text-emerald-700 font-medium">
                        Provisioned Organization:{" "}
                        <Link
                          href={`/tenants/detail/?id=${encodeURIComponent(activeLead.provisionedOrgId)}`}
                          className="font-mono-tech underline"
                        >
                          {activeLead.provisionedOrgId}
                        </Link>
                      </div>
                    )}
                    {activeLead.inviteToken && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyInvite(activeLead.inviteToken!)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                        >
                          <span className="material-symbols-outlined text-[14px]">content_copy</span>
                          <span>Copy Setup Link</span>
                        </button>
                        <Link
                          href={`/pilot-invitation/?token=${encodeURIComponent(activeLead.inviteToken)}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-mono-tech font-semibold hover:bg-emerald-100 transition-colors"
                        >
                          <span>Open Setup Page</span>
                          <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a lead from the list to inspect details.
            </div>
          )}
        </section>
      </div>
    </ControlPlaneShell>
  );
}
