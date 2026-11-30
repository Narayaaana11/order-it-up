"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Key, ShieldCheck } from "lucide-react";
import { BRAND } from "@/lib/constants";
import ModalProvider from "@/components/ModalProvider";
import {
  AuthUser,
  getStoredUser,
  isDemoPreviewSession,
  setDemoPreviewUser,
  setStoredUser,
} from "@/lib/auth";
import { triggerOpenAuthModal } from "@/lib/modalEvents";
import { FounderAdminView } from "@/components/dashboard/FounderAdminView";
import { UnifiedCloudDashboard } from "@/components/dashboard/UnifiedCloudDashboard";

function DashboardShell() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [demoPreview, setDemoPreview] = useState(false);

  useEffect(() => {
    const syncSession = () => {
      if (isDemoPreviewSession()) {
        setDemoPreviewUser(null);
      }
      setCurrentUser(getStoredUser());
      setDemoPreview(false);
      setSessionChecked(true);
    };

    const timer = setTimeout(syncSession, 0);
    window.addEventListener("orderitup_auth_change", syncSession);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("orderitup_auth_change", syncSession);
    };
  }, []);

  const handleSignOut = () => {
    setStoredUser(null);
    router.push("/");
  };

  if (!sessionChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-3 bg-slate-50 text-sm font-semibold text-slate-600">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
        Checking dashboard session…
      </div>
    );
  }

  if (currentUser?.token && !demoPreview && currentUser.role.toLowerCase() === "super_admin") {
    return <FounderAdminView />;
  }

  if (currentUser?.token && !demoPreview) {
    return <UnifiedCloudDashboard user={currentUser} onSignOut={handleSignOut} />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col font-sans">
      <ModalProvider />
      <header className="w-full bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1.5 p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-all"
              title="Return to Home"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <Link href="/" className="flex items-center gap-2.5">
              <img src="/logo.png" alt="Order It Up Logo" className="h-9 w-9 object-contain" />
              <span className="text-xl font-black tracking-tight text-slate-900 leading-none">
                {BRAND.name}
              </span>
            </Link>
          </div>
          <button
            type="button"
            onClick={() => triggerOpenAuthModal("login")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 transition cursor-pointer"
          >
            <Key className="w-4 h-4" />
            Sign In
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-xl p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-600">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-slate-900">Sign in to My Dashboard</h1>
            <p className="text-sm text-slate-600">
              Access live multi-branch sales, GST/tax summaries, Z-reports, inventory, and staff operations with your Order It Up Cloud credentials.
            </p>
          </div>
          <div className="pt-2 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => triggerOpenAuthModal("login")}
              className="w-full py-3 px-4 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 shadow-md shadow-orange-500/20 transition cursor-pointer"
            >
              Sign In with Cloud Credentials
            </button>
            <Link
              href="/"
              className="w-full py-2.5 px-4 rounded-xl font-semibold text-xs text-slate-600 hover:bg-slate-100 transition"
            >
              Return to Home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

function DashboardLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-slate-500 font-sans">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 border-3 border-orange-500/20 border-t-orange-500 rounded-full animate-spin" />
        <p className="text-sm font-semibold text-slate-600">
          Loading Order It Up Cloud Dashboard...
        </p>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardLoadingFallback />}>
      <DashboardShell />
    </Suspense>
  );
}
