"use client";

import React, { useState } from "react";
import Link from "next/link";
import { BarChart3, Layers, LogOut, CreditCard, Home } from "lucide-react";
import type { AuthUser } from "@/lib/auth";
import CloudPortalPage from "./CloudHqPortal";
import { CloudOperationsWorkspace } from "./CloudOperationsWorkspace";

type WorkspaceSection = "hq" | "ops";

export function UnifiedCloudDashboard({
  user,
  onSignOut,
}: {
  user: AuthUser;
  onSignOut: () => void;
}) {
  const [section, setSection] = useState<WorkspaceSection>(() => {
    if (typeof window !== "undefined") {
      const view = new URLSearchParams(window.location.search).get("view");
      if (view === "hq") return "hq";
      if (view === "ops") return "ops";
    }
    return "ops";
  });

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Unified Workspace Switcher Bar */}
      <div className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm px-4 sm:px-6 py-2.5 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div className="flex items-center justify-start gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </Link>
        </div>

        <div className="flex justify-center">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setSection("hq")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                section === "hq"
                  ? "bg-white text-orange-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Cloud HQ &amp; Analytics</span>
            </button>
            <button
              type="button"
              onClick={() => setSection("ops")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                section === "ops"
                  ? "bg-white text-orange-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Live Branch Operations</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <span className="hidden md:inline-block text-xs text-slate-500">
            <strong className="text-slate-800">{user.name}</strong> ({user.role})
          </span>
          <Link
            href="/dashboard/billing"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CreditCard className="w-3.5 h-3.5 text-orange-600" />
            <span>Billing</span>
          </Link>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {/* Active Unified Dashboard View */}
      <div className="flex-1">
        {section === "hq" ? (
          <CloudPortalPage onSwitchToOps={() => setSection("ops")} />
        ) : (
          <CloudOperationsWorkspace user={user} onSignOut={onSignOut} />
        )}
      </div>
    </div>
  );
}
