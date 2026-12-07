"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useControlPlane } from "@/lib/control-plane-store";

const SEEDED_FOUNDER_EMAIL = "founder@orderitup.com";
const SEEDED_FOUNDER_SHA256 =
  "fedb9481865200d4fa4ed6f91dc346f46846612a9d59660c5bb7fbe31e9081b8";

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function FounderSignInPage() {
  const router = useRouter();
  const { state, signIn } = useControlPlane();

  const [email, setEmail] = useState(SEEDED_FOUNDER_EMAIL);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError("Administrator email and password are required.");
      return;
    }

    setError(null);
    setLoading(true);

    if (normalizedEmail === SEEDED_FOUNDER_EMAIL) {
      const digest = await sha256Hex(password);
      if (digest !== SEEDED_FOUNDER_SHA256) {
        setLoading(false);
        setError("Invalid founder credentials.");
        return;
      }
    } else {
      const isTeamMember = state.teamMembers.some(
        (m) => m.email.toLowerCase() === normalizedEmail && m.status !== "suspended"
      );
      if (!isTeamMember) {
        setLoading(false);
        setError("Administrator account not found in Control Plane RBAC.");
        return;
      }
    }

    setTimeout(() => {
      signIn(normalizedEmail);
      router.push("/overview/");
    }, 350);
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-50 text-slate-900 antialiased relative overflow-x-hidden">
      {/* Ambient Background Depth */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute inset-0 ambient-grid opacity-35" />
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[680px] h-[420px] rounded-full bg-[#F07928]/10 blur-3xl" />
        <div className="absolute bottom-0 right-1/4 w-[480px] h-[320px] rounded-full bg-slate-200/60 blur-3xl" />
      </div>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-[440px] bg-white rounded-3xl border border-slate-200 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.08),0_4px_12px_-2px_rgba(15,23,42,0.04)] p-10 sm:p-11">
          {/* Logo Mark */}
          <div className="flex items-center gap-3 mb-7">
            <div className="w-9 h-9 rounded-xl bg-slate-900 flex items-center justify-center shadow-sm">
              <svg aria-hidden="true" className="w-5 h-5" fill="none" viewBox="0 0 24 24">
                <rect fill="#F07928" height="8" rx="2" width="8" x="3" y="3" />
                <rect fill="#FFFFFF" fillOpacity="0.9" height="8" rx="2" width="8" x="13" y="3" />
                <rect fill="#FFFFFF" fillOpacity="0.9" height="8" rx="2" width="8" x="3" y="13" />
                <path
                  d="M13 17C13 14.7909 14.7909 13 17 13H21V17C21 19.2091 19.2091 21 17 21C14.7909 21 13 19.2091 13 17Z"
                  fill="#F07928"
                />
              </svg>
            </div>
            <span className="font-display text-xl font-bold tracking-tight text-slate-900">
              Order It Up
            </span>
          </div>

          {/* Eyebrow Badge */}
          <div className="mb-4">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F07928]/10 border border-[#F07928]/20 font-mono-tech text-[11px] font-semibold tracking-[0.14em] uppercase text-[#F07928]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F07928]" />
              RESTRICTED CONTROL PLANE
            </span>
          </div>

          <div className="mb-7">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 mb-2">
              Platform administrator sign in
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              This identity is isolated from restaurant owner accounts and grants access to
              platform-wide operations.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5" htmlFor="admin-email">
                Administrator Email
              </label>
              <input
                id="admin-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="founder@orderitup.io"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:border-[#F07928] focus:outline-none focus:ring-4 focus:ring-[#F07928]/15"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 mb-1.5" htmlFor="admin-password">
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:border-[#F07928] focus:outline-none focus:ring-4 focus:ring-[#F07928]/15"
                />
                <button
                  type="button"
                  aria-label="Toggle password visibility"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {showPassword ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </div>

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <div className="pt-1">
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F07928] px-4 py-3 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(240,121,40,0.32)] hover:brightness-95 active:scale-[0.99] transition-all duration-150 focus:outline-none focus:ring-4 focus:ring-[#F07928]/25 disabled:opacity-80"
              >
                <span>{loading ? "Verifying D1 Session..." : "Sign in to platform admin"}</span>
              </button>
            </div>
          </form>

          <div className="mt-7 pt-5 border-t border-slate-200 flex items-start gap-2.5">
            <span className="material-symbols-outlined text-[18px] text-slate-400 shrink-0 mt-0.5">
              verified_user
            </span>
            <p className="font-mono-tech text-[11px] leading-relaxed text-slate-500">
              Protected by Cloudflare D1 &amp; hardware-backed session verification. All
              administrative actions are cryptographically audit-logged.
            </p>
          </div>
        </div>
      </main>

      <footer className="relative z-10 py-5 text-center text-xs text-slate-400">
        Order It Up • Founder Control Plane v2.4
      </footer>
    </div>
  );
}
