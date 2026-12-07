"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getAppUrl } from "@/lib/cloud-api";
import { useControlPlane } from "@/lib/control-plane-store";

function PilotInvitationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activatePilotAccount } = useControlPlane();

  const [token, setToken] = useState(searchParams.get("token") || "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [error, setError] = useState<string | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const [activatedOrg, setActivatedOrg] = useState<{ id: string; name: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      setError("Pilot invitation token is required.");
      return;
    }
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
    try {
      const org = await activatePilotAccount({
        token: token.trim(),
        password,
        timezone,
      });
      setActivatedOrg(org);
    } catch (err: any) {
      setError(err?.message || "Failed to redeem pilot invitation token.");
    } finally {
      setProvisioning(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased">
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
              Enter your pilot invitation token and set your owner password to provision your D1
              workspace and launch Order It Up.
            </p>
          </div>

          {activatedOrg ? (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 space-y-4">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-emerald-600 mt-0.5">
                  check_circle
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-emerald-950">
                    Workspace Provisioned ({activatedOrg.name})
                  </h2>
                  <p className="text-xs text-emerald-800 mt-1 font-mono-tech">
                    Org ID: {activatedOrg.id} • Timezone: {timezone}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={getAppUrl("/auth/login/")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-lg bg-[#F07928] text-white text-xs font-semibold hover:brightness-95 transition-all"
                >
                  Launch Merchant Cloud POS →
                </a>
                <button
                  type="button"
                  onClick={() => router.push("/tenants/")}
                  className="px-4 py-2 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-100/50 transition-colors"
                >
                  View in Tenant Directory
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="invite-token">
                  Invitation Token
                </label>
                <input
                  id="invite-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste approved pilot invitation token"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-mono-tech text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none transition-all"
                />
              </div>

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
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/20 focus:outline-none transition-all"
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

              {error && <p className="text-xs text-red-600 font-medium">{error}</p>}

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
    </div>
  );
}

export default function PilotInvitationPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading invitation...</div>}>
      <PilotInvitationContent />
    </Suspense>
  );
}
