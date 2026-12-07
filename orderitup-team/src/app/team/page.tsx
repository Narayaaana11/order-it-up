"use client";

import React, { useState } from "react";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { TeamMember, useControlPlane } from "@/lib/control-plane-store";

const ROLES: TeamMember["role"][] = [
  "Founder • Superadmin",
  "Operations Lead",
  "Support Engineer",
  "Billing & Finance",
  "Read-Only Auditor",
];

export default function InternalTeamRbacPage() {
  const { state, inviteTeamMember, updateMemberRole } = useControlPlane();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamMember["role"]>("Support Engineer");
  const [notice, setNotice] = useState<string | null>(null);

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    inviteTeamMember(name.trim(), email.trim(), role);
    setNotice(`Invited ${name.trim()} (${email.trim()}) as ${role}`);
    setName("");
    setEmail("");
    setTimeout(() => setNotice(null), 3500);
  };

  return (
    <ControlPlaneShell
      title="Internal Team & Role-Based Access"
      subtitle="Manage Order It Up platform administrators, MFA enforcement, and least-privilege RBAC policies"
    >
      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {/* Invite Form */}
      <section className="bg-white rounded-xl border border-slate-200 p-6">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">
          Invite Internal Team Member
        </h2>
        <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#F07928] focus:outline-none"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@orderitup.io"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#F07928] focus:outline-none"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as TeamMember["role"])}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-[#F07928] focus:outline-none"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-[#F07928] text-white text-xs font-semibold px-4 py-2 hover:brightness-95 transition-all"
          >
            Send RBAC Invite
          </button>
        </form>
      </section>

      {/* Team Table */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Platform Administrators ({state.teamMembers.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-6">Member</th>
                <th className="py-3.5 px-4">Assigned Role</th>
                <th className="py-3.5 px-4">MFA Status</th>
                <th className="py-3.5 px-4">Account Status</th>
                <th className="py-3.5 px-6 text-right">Last Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {state.teamMembers.map((member) => (
                <tr key={member.id} className="hover:bg-slate-50/70">
                  <td className="py-4 px-6">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700">
                        {member.initials}
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900 text-xs">
                          {member.name}
                        </div>
                        <div className="font-mono-tech text-[11px] text-slate-500">
                          {member.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-4 px-4">
                    <select
                      value={member.role}
                      onChange={(e) =>
                        updateMemberRole(member.id, e.target.value as TeamMember["role"])
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800 focus:border-[#F07928] focus:outline-none"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-4 px-4">
                    {member.mfaEnabled ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <span className="material-symbols-outlined text-[13px]">
                          verified_user
                        </span>
                        Hardware MFA
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Pending Setup
                      </span>
                    )}
                  </td>
                  <td className="py-4 px-4">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                        member.status === "active"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      {member.status}
                    </span>
                  </td>
                  <td className="py-4 px-6 text-right text-xs text-slate-500">
                    {member.lastActive}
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
