"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useControlPlane } from "@/lib/control-plane-store";

export default function PilotInvitationPage() {
  const router = useRouter();
  const { activatePilotAccount } = useControlPlane();

  const [restaurantName] = useState("Spice Garden Bistro");
  const [ownerEmail] = useState("founder@spicegardenbistro.in");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [error, setError] = useState<string | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const [activatedOrgId, setActivatedOrgId] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setError(null);
    setProvisioning(true);
    setTimeout(() => {
      const tenant = activatePilotAccount({
        restaurantName,
        ownerEmail,
        timezone,
      });
      setProvisioning(false);
      setActivatedOrgId(tenant.id);
    }, 550);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased">
      {/* Header */}
      <header className="w-full bg-white/80 backdrop-blur-md sticky top-0 z-30 border-b border-slate-200/70">
        <div className="flex items-center justify-between w-full max-w-7xl mx-auto px-6 py-4">
          <Link href="/overview/" className="flex items-center gap-3 group">
            <div className="w-9 h-9 rounded-lg bg-[#F07928] flex items-center justify-center text-white shadow-sm group-hover:scale-95 transition-transform duration-150">
              <span className="material-symbols-outlined text-[20px]">restaurant_menu</span>
            </div>
            <span className="font-display text-xl font-bold tracking-tight text-slate-900">
              Order It Up
            </span>
          </Link>
          <Link
            href="/overview/"
            className="text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">dashboard</span>
            <span>Control Plane</span>
          </Link>
        </div>
      </header>

      {/* Main Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-12 sm:py-16">
        <div className="w-full max-w-[540px] bg-white rounded-3xl border border-slate-200 shadow-sm p-8 sm:p-10">
          <div className="flex justify-center sm:justify-start mb-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs font-semibold tracking-wide">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>APPROVED INVITATION</span>
            </div>
          </div>

          <div className="mb-7">
            <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 leading-tight mb-2">
              Activate Your Restaurant Account
            </h1>
            <p className="text-sm sm:text-[15px] text-slate-500 leading-relaxed">
              Your pilot environment is provisioned and ready. Set your password to launch your POS.
            </p>
          </div>

          {/* Locked Context Pills */}
          <div className="space-y-3 mb-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Restaurant Name
                  </span>
                  <span className="material-symbols-outlined text-[14px] text-slate-400">
                    lock
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-800 truncate">
                  {restaurantName}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Owner Email
                  </span>
                  <span className="material-symbols-outlined text-[14px] text-slate-400">
                    lock
                  </span>
                </div>
                <p className="text-sm font-mono-tech text-slate-700 truncate">
                  {ownerEmail}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50/60 border border-emerald-200/70 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[16px]">verified</span>
                </div>
                <span className="text-xs sm:text-sm font-medium text-emerald-900 truncate">
                  Custom Feature Bundle • Yearly 2 Months Free
                </span>
              </div>
              <span className="text-[11px] font-mono-tech font-medium text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md shrink-0">
                PILOT
              </span>
            </div>
          </div>

          {activatedOrgId ? (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 space-y-4">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-emerald-600 mt-0.5">
                  check_circle
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-emerald-950">
                    Workspace Provisioned ({activatedOrgId})
                  </h2>
                  <p className="text-xs text-emerald-800 mt-1">
                    {restaurantName} is now active in the Tenant Directory with D1 storage in{" "}
                    <span className="font-mono-tech">{timezone}</span>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => router.push("/tenants/")}
                  className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors"
                >
                  View in Tenant Directory
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/overview/")}
                  className="px-4 py-2 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-100/50 transition-colors"
                >
                  Back to Control Plane
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="password">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none transition-all"
                  />
                  <button
                    type="button"
                    aria-label="Toggle password visibility"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {showPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="confirm-password">
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="confirm-password"
                    type={showConfirm ? "text" : "password"}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className={`w-full rounded-xl border bg-white px-3.5 py-2.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-all ${
                      error
                        ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                        : "border-slate-200 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20"
                    }`}
                  />
                  <button
                    type="button"
                    aria-label="Toggle confirm password visibility"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {showConfirm ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
                {error && <p className="mt-1.5 text-xs text-red-600 font-medium">{error}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="timezone">
                  Store Timezone
                </label>
                <div className="relative">
                  <select
                    id="timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none transition-all"
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST, UTC+05:30)</option>
                    <option value="Asia/Dubai">Asia/Dubai (GST, UTC+04:00)</option>
                    <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+08:00)</option>
                    <option value="Europe/London">Europe/London (GMT, UTC+00:00)</option>
                    <option value="America/New_York">America/New_York (EST, UTC-05:00)</option>
                  </select>
                  <span className="material-symbols-outlined pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400 text-[20px]">
                    expand_more
                  </span>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={provisioning}
                  className="w-full rounded-xl bg-[#F07928] hover:bg-[#F07928]/90 active:scale-[0.99] text-white font-semibold text-sm py-3 px-5 shadow-sm transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-80 disabled:cursor-wait"
                >
                  <span>
                    {provisioning ? "Provisioning POS Workspace..." : "Create Account & Launch POS"}
                  </span>
                  {!provisioning && (
                    <span className="material-symbols-outlined text-[18px]">rocket_launch</span>
                  )}
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <span className="material-symbols-outlined text-[15px] text-slate-400">
              verified_user
            </span>
            <span>Protected by Cloudflare D1 &amp; end-to-end encrypted.</span>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full bg-white/60 border-t border-slate-200/70">
        <div className="flex flex-col sm:flex-row items-center justify-between w-full max-w-7xl mx-auto px-6 py-4 gap-4">
          <p className="text-xs text-slate-500 text-center sm:text-left">
            © 2026 Order It Up. All rights reserved. SOC2 Type II &amp; End-to-End Encrypted.
          </p>
          <nav className="flex flex-wrap items-center justify-center gap-5 text-xs text-slate-500">
            <span className="hover:text-slate-900">Security</span>
            <span className="hover:text-slate-900">Privacy Policy</span>
            <span className="hover:text-slate-900">Terms of Service</span>
            <span className="hover:text-slate-900">System Status</span>
          </nav>
        </div>
      </footer>
    </div>
  );
}
