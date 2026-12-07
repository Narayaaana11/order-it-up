"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getAppUrl, getLandingUrl } from "@/lib/cloud-api";
import { useControlPlane } from "@/lib/control-plane-store";

interface NavItem {
  label: string;
  href: string;
  icon: string;
  badge?: string | number;
  matchPrefixes?: string[];
  external?: boolean;
}

interface ControlPlaneShellProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function ControlPlaneShell({
  title,
  subtitle,
  badge,
  actions,
  children,
}: ControlPlaneShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, isAuthenticated, isLoading, apiError, signOut } = useControlPlane();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login/");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#f8f7f6] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600 bg-white px-5 py-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="w-4 h-4 rounded-full border-2 border-[#F07928] border-t-transparent animate-spin" />
          <span>Verifying Control Plane D1 session...</span>
        </div>
      </div>
    );
  }

  const openIncidentsCount = state.incidents.filter((i) => i.status !== "resolved").length;
  const failedWebhooksCount = state.webhooks.filter((w) => w.status === "failed").length;
  const newLeadsCount = state.leads.filter((l) => l.stage === "new").length;

  const coreNav: NavItem[] = [
    { label: "Overview", href: "/overview/", icon: "dashboard", matchPrefixes: ["/overview", "/"] },
    { label: "Leads & CRM", href: "/leads/", icon: "group", badge: newLeadsCount || undefined, matchPrefixes: ["/leads"] },
    { label: "Tenants", href: "/tenants/", icon: "storefront", matchPrefixes: ["/tenants"] },
    { label: "Feature Quotes", href: "/configurator/", icon: "request_quote", matchPrefixes: ["/configurator"] },
    { label: "Payments & Webhooks", href: "/payments/", icon: "payments", badge: failedWebhooksCount || undefined, matchPrefixes: ["/payments", "/webhooks"] },
    { label: "Audit Log", href: "/audit-log/", icon: "history", matchPrefixes: ["/audit-log"] },
  ];

  const platformNav: NavItem[] = [
    { label: "Plans & Flags", href: "/plans-flags/", icon: "tune", matchPrefixes: ["/plans-flags"] },
    { label: "Team & RBAC", href: "/team/", icon: "admin_panel_settings", matchPrefixes: ["/team"] },
    { label: "Incident Monitor", href: "/incidents/", icon: "crisis_alert", badge: openIncidentsCount || undefined, matchPrefixes: ["/incidents"] },
  ];

  const portalNav: NavItem[] = [
    { label: "Public POS Request", href: "/request-access/", icon: "add_business", matchPrefixes: ["/request-access"] },
    { label: "Pilot Invitation", href: "/pilot-invitation/", icon: "mark_email_read", matchPrefixes: ["/pilot-invitation"] },
    { label: "Merchant Cloud POS", href: getAppUrl("/auth/login/"), icon: "point_of_sale", external: true },
    { label: "Public Landing Site", href: getLandingUrl("/"), icon: "public", external: true },
  ];

  const isActive = (item: NavItem) => {
    if (item.external) return false;
    if (item.href === "/overview/" && pathname === "/") return true;
    return (item.matchPrefixes || [item.href]).some(
      (prefix) => prefix !== "/" && pathname.startsWith(prefix)
    );
  };

  const handleSignOut = () => {
    signOut();
    router.push("/login/");
  };

  const renderNavItem = (item: NavItem) => {
    const active = isActive(item);
    const className = `flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
      active
        ? "bg-[#F07928]/10 text-[#F07928] font-semibold"
        : "text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium"
    }`;

    const content = (
      <>
        <span className="flex items-center gap-3 min-w-0">
          <span
            className={`material-symbols-outlined text-[20px] ${
              active ? "icon-filled" : ""
            }`}
          >
            {item.icon}
          </span>
          <span className="truncate">{item.label}</span>
        </span>
        {item.badge !== undefined && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
              active ? "bg-[#F07928] text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            {item.badge}
          </span>
        )}
        {item.external && (
          <span className="material-symbols-outlined text-[15px] text-slate-400">
            open_in_new
          </span>
        )}
      </>
    );

    if (item.external) {
      return (
        <a
          key={item.href}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          className={className}
        >
          {content}
        </a>
      );
    }

    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setSidebarOpen(false)}
        className={className}
      >
        {content}
      </Link>
    );
  };

  const session = state.session!;

  return (
    <div className="flex min-h-screen bg-[#f8f7f6]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col justify-between transform transition-transform duration-200 ease-in-out ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="overflow-y-auto flex-1">
          <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
            <Link href="/overview/" className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#F07928] flex items-center justify-center text-white shadow-xs">
                <span className="material-symbols-outlined icon-filled text-[20px]">
                  receipt_long
                </span>
              </div>
              <div>
                <span className="font-bold text-base tracking-tight text-slate-900 block leading-none">
                  Order It Up
                </span>
                <span className="text-[11px] font-medium text-slate-500 tracking-wide">
                  Control Plane
                </span>
              </div>
            </Link>
            <button
              type="button"
              aria-label="Close sidebar"
              className="lg:hidden p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              onClick={() => setSidebarOpen(false)}
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div className="p-3 space-y-5">
            <nav className="space-y-1" aria-label="Control Plane Navigation">
              {coreNav.map(renderNavItem)}
            </nav>

            <div>
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Platform &amp; SRE
              </p>
              <nav className="space-y-1" aria-label="Platform Administration">
                {platformNav.map(renderNavItem)}
              </nav>
            </div>

            <div>
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Connected Portals
              </p>
              <nav className="space-y-1" aria-label="Connected Portals">
                {portalNav.map(renderNavItem)}
              </nav>
            </div>
          </div>
        </div>

        <div className="p-3 border-t border-slate-200 bg-white">
          <div className="px-3 py-2 mb-1.5 flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
              {session.initials}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {session.name}
              </p>
              <p className="text-[11px] text-slate-500 truncate">{session.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-slate-600 hover:text-red-600 hover:bg-red-50 font-medium text-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">logout</span>
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 min-h-16 bg-white/90 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open sidebar"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              onClick={() => setSidebarOpen(true)}
            >
              <span className="material-symbols-outlined text-[22px]">menu</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
                  {title}
                </h1>
                {badge}
              </div>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>

          {actions && <div className="flex items-center gap-3 shrink-0">{actions}</div>}
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {apiError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
              {apiError}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
