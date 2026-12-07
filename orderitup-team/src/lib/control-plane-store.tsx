"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  clearStoredAdminSession,
  createPilotInvitationForLead,
  createQuoteApi,
  fetchAuditLogs,
  fetchFeatureCatalog,
  fetchIncidents,
  fetchInvoices,
  fetchOverview,
  fetchPilotRequests,
  fetchPlans,
  fetchPlatformAdminMe,
  fetchTeamMembers,
  fetchTenants,
  fetchWebhookEvents,
  getStoredAdminEmail,
  getStoredAdminToken,
  inviteTeamMemberApi,
  loginPlatformAdmin,
  redeemPilotInvitation,
  retryWebhookEvent,
  startTenantImpersonation,
  submitPublicPilotRequest,
  updateFeatureCatalogItem,
  updateIncidentStatusApi,
  updatePilotRequestStatus,
  updateTeamMemberRoleApi,
  updateTenantAccountStatus,
} from "@/lib/cloud-api";

export type LeadStage = "new" | "qualified" | "quote_sent" | "pilot_approved" | "converted";

export interface Lead {
  id: string;
  restaurantName: string;
  city: string;
  ownerName: string;
  email: string;
  phone: string;
  outlets: number;
  terminals: number;
  stage: LeadStage;
  modules: string[];
  estimatedMrr: number;
  createdAt: string;
  notes: string;
  inviteToken?: string;
}

export interface TerminalNode {
  id: string;
  name: string;
  branch: string;
  version: string;
  status: "online" | "offline" | "syncing";
  lastHeartbeat: string;
  offlineQueue: number;
}

export interface Tenant {
  id: string;
  name: string;
  city: string;
  plan: "Enterprise" | "Growth" | "Starter" | "Trial";
  status: "active" | "trial" | "suspended";
  branches: number;
  terminals: number;
  onlineTerminals: number;
  mrr: number;
  gmv30d: number;
  orders30d: number;
  lastActive: string;
  createdAt: string;
  trialDaysLeft?: number;
  ownerName: string;
  ownerEmail: string;
  timezone: string;
  d1DatabaseId: string;
  modules: string[];
  terminalNodes: TerminalNode[];
}

export interface Invoice {
  id: string;
  orgId: string;
  orgName: string;
  amount: number;
  status: "paid" | "pending" | "overdue";
  dueDate: string;
  paidAt?: string;
  method: string;
}

export interface WebhookEvent {
  id: string;
  provider: "Razorpay" | "Stripe" | "Zomato" | "Swiggy";
  eventType: string;
  orgName: string;
  status: "failed" | "delivered" | "recovered";
  httpCode: number;
  attempts: number;
  timestamp: string;
  errorMessage?: string;
  payload: Record<string, unknown>;
  diffBefore: Record<string, unknown>;
  diffAfter: Record<string, unknown>;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  target: string;
  targetType: "tenant" | "lead" | "webhook" | "flag" | "team" | "auth" | "quote";
  severity: "info" | "warning" | "critical";
  ipAddress: string;
  details: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
}

export interface PlanTier {
  id: string;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  includedTerminals: number;
  activeOrgs: number;
  features: string[];
}

export interface FeatureFlag {
  key: string;
  name: string;
  description: string;
  category: string;
  enabledGlobal: boolean;
  rolloutPct: number;
  monthlyAddonPrice: number;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: "Founder • Superadmin" | "Operations Lead" | "Support Engineer" | "Billing & Finance" | "Read-Only Auditor";
  status: "active" | "invited" | "suspended";
  mfaEnabled: boolean;
  lastActive: string;
}

export interface Incident {
  id: string;
  title: string;
  source: "Terminal" | "Swiggy" | "Zomato" | "Razorpay" | "D1 Sync";
  severity: "critical" | "warning" | "resolved";
  status: "investigating" | "identified" | "resolved";
  affectedOrgs: number;
  startedAt: string;
  summary: string;
}

export interface AdminSession {
  email: string;
  name: string;
  role: string;
  initials: string;
  signedInAt: string;
}

export interface OverviewSummary {
  totalOrgs: number;
  trialOrgs: number;
  totalBranches: number;
  totalTerminals: number;
  orders30d: number;
  mrrInr: number;
  gmvInr: number;
}

interface ControlPlaneState {
  session: AdminSession | null;
  overview: OverviewSummary;
  leads: Lead[];
  tenants: Tenant[];
  invoices: Invoice[];
  webhooks: WebhookEvent[];
  auditLogs: AuditLogEntry[];
  plans: PlanTier[];
  featureFlags: FeatureFlag[];
  teamMembers: TeamMember[];
  incidents: Incident[];
}

const EMPTY_STATE: ControlPlaneState = {
  session: null,
  overview: {
    totalOrgs: 0,
    trialOrgs: 0,
    totalBranches: 0,
    totalTerminals: 0,
    orders30d: 0,
    mrrInr: 0,
    gmvInr: 0,
  },
  leads: [],
  tenants: [],
  invoices: [],
  webhooks: [],
  auditLogs: [],
  plans: [],
  featureFlags: [],
  teamMembers: [],
  incidents: [],
};

function mapBackendPilotStatus(status: string): LeadStage {
  const s = (status || "").toLowerCase();
  if (s === "approved" || s === "invited") return "pilot_approved";
  if (s === "converted") return "converted";
  if (s === "contacted" || s === "quote_sent") return "quote_sent";
  if (s === "reviewing" || s === "qualified") return "qualified";
  return "new";
}

function mapStageToBackend(stage: LeadStage): string {
  switch (stage) {
    case "new":
      return "new";
    case "qualified":
      return "reviewing";
    case "quote_sent":
      return "contacted";
    case "pilot_approved":
      return "approved";
    case "converted":
      return "converted";
  }
}

function mapPlanName(code: string | null | undefined, subStatus?: string | null): Tenant["plan"] {
  if (subStatus === "trial") return "Trial";
  const c = (code || "").toLowerCase();
  if (c === "enterprise") return "Enterprise";
  if (c === "pro" || c === "growth") return "Growth";
  return "Starter";
}

interface ControlPlaneContextValue {
  state: ControlPlaneState;
  isAuthenticated: boolean;
  isLoading: boolean;
  apiError: string | null;
  refreshAll: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  addLead: (lead: {
    contactName: string;
    restaurantName: string;
    email: string;
    phone: string;
    city: string;
    country: string;
    businessType: string;
    outlets: number;
    modules: string[];
  }) => Promise<string>;
  updateLeadStage: (leadId: string, stage: LeadStage, reason?: string) => Promise<void>;
  activatePilotAccount: (params: {
    token: string;
    password: string;
    timezone: string;
  }) => Promise<{ id: string; name: string }>;
  replayWebhook: (webhookId: string) => Promise<void>;
  toggleFeatureFlag: (key: string) => Promise<void>;
  updateFlagRollout: (key: string, pct: number) => void;
  inviteTeamMember: (name: string, email: string, role: TeamMember["role"]) => Promise<void>;
  updateMemberRole: (memberId: string, role: TeamMember["role"]) => Promise<void>;
  updateIncidentStatus: (incidentId: string, status: Incident["status"]) => Promise<void>;
  impersonateTenant: (tenantId: string) => Promise<string>;
  toggleTenantStatus: (tenantId: string) => Promise<void>;
  saveQuote: (payload: {
    targetName: string;
    billingCycle: "monthly" | "yearly";
    outlets: number;
    discountPct: number;
    modules: string[];
    monthlyTotalInr: number;
    yearlyTotalInr: number;
  }) => Promise<void>;
}

const ControlPlaneContext = createContext<ControlPlaneContextValue | null>(null);

export function ControlPlaneProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<ControlPlaneState>(EMPTY_STATE);
  const [isLoading, setIsLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    const token = getStoredAdminToken();
    if (!token) {
      setState(EMPTY_STATE);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setApiError(null);
    try {
      const meRes = await fetchPlatformAdminMe();
      const email = meRes.admin.email || getStoredAdminEmail() || "founder@orderitup.com";

      const [
        overviewRes,
        leadsRes,
        tenantsRes,
        plansRes,
        catalogRes,
        webhooksRes,
        invoicesRes,
        auditRes,
        teamRes,
        incidentsRes,
      ] = await Promise.allSettled([
        fetchOverview(),
        fetchPilotRequests(),
        fetchTenants(),
        fetchPlans(),
        fetchFeatureCatalog(),
        fetchWebhookEvents(),
        fetchInvoices(),
        fetchAuditLogs(),
        fetchTeamMembers(),
        fetchIncidents(),
      ]);

      const overviewData = overviewRes.status === "fulfilled" ? overviewRes.value : null;
      const inrMrr =
        overviewData?.monthly_recurring_revenue_by_currency?.find((c) => c.currency === "INR")
          ?.amount ?? 0;
      const inrGmv =
        overviewData?.last_30_days?.gross_merchandise_value_by_currency?.find(
          (c) => c.currency === "INR"
        )?.amount ?? 0;

      const leads: Lead[] =
        leadsRes.status === "fulfilled"
          ? (leadsRes.value.requests || []).map((r: any) => {
              let mods: string[] = [];
              try {
                mods = JSON.parse(r.selected_features_json || "[]");
              } catch {
                mods = [];
              }
              return {
                id: r.id,
                restaurantName: r.restaurant_name,
                city: r.city || "India",
                ownerName: r.contact_name,
                email: r.email,
                phone: r.phone || "",
                outlets: Number(r.outlets || 1),
                terminals: Number(r.outlets || 1) * 2,
                stage: mapBackendPilotStatus(r.status),
                modules: Array.isArray(mods) ? mods : [],
                estimatedMrr: Number(r.estimated_monthly_minor || 49900) / 100,
                createdAt: r.created_at ? new Date(r.created_at).toLocaleString() : "Recent",
                notes: r.internal_notes || r.notes || "",
                inviteToken: r.invitation_token || undefined,
              };
            })
          : [];

      const tenants: Tenant[] =
        tenantsRes.status === "fulfilled"
          ? (tenantsRes.value.tenants || []).map((t: any) => ({
              id: t.id,
              name: t.name,
              city: t.timezone?.split("/")[1]?.replace("_", " ") || t.country || "India",
              plan: mapPlanName(t.plan_code, t.subscription_status),
              status:
                t.account_status === "suspended"
                  ? "suspended"
                  : t.subscription_status === "trial"
                  ? "trial"
                  : "active",
              branches: Number(t.branch_count || 0),
              terminals: Number(t.terminal_count || 0),
              onlineTerminals: Number(t.terminal_count || 0),
              mrr: Number(t.amount_minor || 0) / 100,
              gmv30d: 0,
              orders30d: 0,
              lastActive: t.last_terminal_seen_at
                ? new Date(t.last_terminal_seen_at).toLocaleString()
                : "No heartbeat yet",
              createdAt: t.created_at ? new Date(t.created_at).toLocaleDateString() : "",
              ownerName: t.legal_name || t.name,
              ownerEmail: "",
              timezone: t.timezone || "Asia/Kolkata",
              d1DatabaseId: "orderitup-d1-prod",
              modules: [],
              terminalNodes: [],
            }))
          : [];

      const plans: PlanTier[] =
        plansRes.status === "fulfilled"
          ? (plansRes.value.plans || []).map((p: any) => ({
              id: p.code,
              name: p.name,
              monthlyPrice: Number(p.monthly_price || 0),
              yearlyPrice: Number(p.yearly_price || 0),
              includedTerminals: Number(p.entitlements?.max_terminals || 2),
              activeOrgs: tenants.filter(
                (t) => t.plan.toLowerCase() === String(p.code).toLowerCase()
              ).length,
              features: Object.keys(p.entitlements || {}).filter(
                (k) => p.entitlements[k] === true
              ),
            }))
          : [];

      const featureFlags: FeatureFlag[] =
        catalogRes.status === "fulfilled"
          ? (catalogRes.value.features || []).map((f: any) => ({
              key: f.key,
              name: f.name,
              description: f.description,
              category: f.category || "Core POS",
              enabledGlobal: Boolean(f.isActive),
              rolloutPct: f.isActive ? 100 : 0,
              monthlyAddonPrice: Number(f.monthlyPriceMinor || 0) / 100,
            }))
          : [];

      const webhooks: WebhookEvent[] =
        webhooksRes.status === "fulfilled"
          ? (webhooksRes.value.events || []).map((w: any) => ({
              id: w.id,
              provider: "Razorpay",
              eventType: w.event_type || "payment.webhook",
              orgName: w.provider_order_id || "SaaS Subscription",
              status:
                w.status === "failed"
                  ? "failed"
                  : w.status === "processed"
                  ? "delivered"
                  : "recovered",
              httpCode: w.status === "failed" ? 500 : 200,
              attempts: 1,
              timestamp: w.received_at ? new Date(w.received_at).toLocaleString() : "",
              errorMessage: w.error_code || undefined,
              payload: w,
              diffBefore: { status: w.status },
              diffAfter: { status: "processed" },
            }))
          : [];

      const invoices: Invoice[] =
        invoicesRes.status === "fulfilled"
          ? (invoicesRes.value.invoices || []).map((inv: any) => ({
              id: inv.id,
              orgId: inv.organization_id || "",
              orgName: inv.organization_name || inv.organization_id || "Organization",
              amount: Number(inv.amount_minor || 0) / 100,
              status:
                inv.status === "paid"
                  ? "paid"
                  : inv.status === "failed"
                  ? "overdue"
                  : "pending",
              dueDate: inv.created_at ? new Date(inv.created_at).toLocaleDateString() : "",
              paidAt: inv.paid_at ? new Date(inv.paid_at).toLocaleString() : undefined,
              method: inv.provider || "Razorpay",
            }))
          : [];

      const auditLogs: AuditLogEntry[] =
        auditRes.status === "fulfilled"
          ? (auditRes.value.logs || []).map((l: any) => {
              let beforeState: Record<string, unknown> | undefined;
              let afterState: Record<string, unknown> | undefined;
              try {
                if (l.before_json) beforeState = JSON.parse(l.before_json);
              } catch {}
              try {
                if (l.after_json) afterState = JSON.parse(l.after_json);
              } catch {}
              return {
                id: l.id,
                timestamp: l.created_at ? new Date(l.created_at).toLocaleString() : "",
                actorName: l.actor_email?.split("@")[0] || "Admin",
                actorEmail: l.actor_email || "",
                actorRole: "Platform Admin",
                action: l.action,
                target: l.organization_name || l.organization_id || "Platform",
                targetType: l.action?.includes("webhook")
                  ? "webhook"
                  : l.action?.includes("team")
                  ? "team"
                  : l.action?.includes("feature")
                  ? "flag"
                  : "tenant",
                severity: l.action?.includes("suspend") || l.action?.includes("impersonat")
                  ? "critical"
                  : l.action?.includes("retry")
                  ? "warning"
                  : "info",
                ipAddress: "Cloudflare Edge",
                details: l.reason || l.action,
                beforeState,
                afterState,
              };
            })
          : [];

      const teamMembers: TeamMember[] =
        teamRes.status === "fulfilled"
          ? (teamRes.value.members || []).map((m: any) => ({
              id: m.id,
              name: m.name,
              email: m.email,
              initials: (m.name || "FO")
                .split(" ")
                .map((s: string) => s[0])
                .join("")
                .slice(0, 2)
                .toUpperCase(),
              role: m.role,
              status: m.status,
              mfaEnabled: Boolean(m.mfa_enabled),
              lastActive: m.last_active_at
                ? new Date(m.last_active_at).toLocaleString()
                : "Invite pending",
            }))
          : [];

      const incidents: Incident[] = [];
      if (incidentsRes.status === "fulfilled") {
        const overrides = incidentsRes.value.incident_overrides || {};
        for (const st of incidentsRes.value.stale_terminals || []) {
          const id = `TERM-${st.id}`;
          const status = (overrides[id] as Incident["status"]) || "investigating";
          incidents.push({
            id,
            title: `Stale Terminal Heartbeat: ${st.terminal_name || st.id}`,
            source: "Terminal",
            severity: status === "resolved" ? "resolved" : "warning",
            status,
            affectedOrgs: 1,
            startedAt: st.last_seen_at ? new Date(st.last_seen_at).toLocaleString() : "Never seen",
            summary: `${st.organization_name} (${st.branch_name || "Main"}) • Version ${st.app_version || "unknown"}`,
          });
        }
        for (const fw of incidentsRes.value.failed_webhooks || []) {
          const id = `WH-${fw.id}`;
          const status = (overrides[id] as Incident["status"]) || "investigating";
          incidents.push({
            id,
            title: `Failed Webhook: ${fw.event_type}`,
            source: "Razorpay",
            severity: status === "resolved" ? "resolved" : "critical",
            status,
            affectedOrgs: 1,
            startedAt: fw.created_at ? new Date(fw.created_at).toLocaleString() : "Recent",
            summary: fw.error_message || `Provider event ${fw.provider_event_id}`,
          });
        }
      }

      setState({
        session: {
          email,
          name: email === "founder@orderitup.com" ? "Founder" : email.split("@")[0],
          role: "Founder • Superadmin",
          initials: email.slice(0, 2).toUpperCase(),
          signedInAt: new Date().toISOString(),
        },
        overview: {
          totalOrgs: overviewData?.tenants?.total ?? tenants.length,
          trialOrgs: overviewData?.tenants?.trial ?? 0,
          totalBranches: overviewData?.infrastructure?.branches ?? 0,
          totalTerminals: overviewData?.infrastructure?.terminals ?? 0,
          orders30d: overviewData?.last_30_days?.orders ?? 0,
          mrrInr: inrMrr,
          gmvInr: inrGmv,
        },
        leads,
        tenants,
        invoices,
        webhooks,
        auditLogs,
        plans,
        featureFlags,
        teamMembers,
        incidents,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        clearStoredAdminSession();
        setState(EMPTY_STATE);
      } else {
        setApiError(err?.message || "Failed to load Control Plane data");
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshAll]);

  const signIn = async (email: string, password: string) => {
    await loginPlatformAdmin(email, password);
    await refreshAll();
  };

  const signOut = () => {
    clearStoredAdminSession();
    setState(EMPTY_STATE);
  };

  const addLead = async (input: {
    contactName: string;
    restaurantName: string;
    email: string;
    phone: string;
    city: string;
    country: string;
    businessType: string;
    outlets: number;
    modules: string[];
  }) => {
    const res = await submitPublicPilotRequest({
      contact_name: input.contactName,
      restaurant_name: input.restaurantName,
      email: input.email,
      phone: input.phone,
      city: input.city,
      country: input.country,
      business_type: input.businessType,
      outlets: input.outlets,
      selected_features: input.modules,
    });
    if (getStoredAdminToken()) {
      await refreshAll();
    }
    return res.request?.id || "submitted";
  };

  const updateLeadStage = async (
    leadId: string,
    stage: LeadStage,
    reason = "Updated pipeline stage from Order It Up Control Plane."
  ) => {
    await updatePilotRequestStatus(leadId, {
      status: mapStageToBackend(stage),
      reason,
    });
    if (stage === "pilot_approved") {
      try {
        await createPilotInvitationForLead(leadId);
      } catch {
        // Invitation may already exist
      }
    }
    await refreshAll();
  };

  const activatePilotAccount = async (params: {
    token: string;
    password: string;
    timezone: string;
  }) => {
    const res = await redeemPilotInvitation(params);
    return {
      id: res.organization?.id || "provisioned",
      name: res.organization?.name || "Restaurant Workspace",
    };
  };

  const replayWebhook = async (webhookId: string) => {
    await retryWebhookEvent(
      webhookId,
      "Manual webhook recovery triggered from Control Plane."
    );
    await refreshAll();
  };

  const toggleFeatureFlag = async (key: string) => {
    const flag = state.featureFlags.find((f) => f.key === key);
    if (!flag) return;
    await updateFeatureCatalogItem(key, {
      monthly_price_minor: Math.round(flag.monthlyAddonPrice * 100),
      is_active: !flag.enabledGlobal,
      reason: `Toggled ${key} global availability from Control Plane.`,
    });
    await refreshAll();
  };

  const updateFlagRollout = (key: string, pct: number) => {
    setState((prev) => ({
      ...prev,
      featureFlags: prev.featureFlags.map((f) =>
        f.key === key ? { ...f, rolloutPct: pct } : f
      ),
    }));
  };

  const inviteTeamMember = async (
    name: string,
    email: string,
    role: TeamMember["role"]
  ) => {
    await inviteTeamMemberApi({ name, email, role });
    await refreshAll();
  };

  const updateMemberRole = async (memberId: string, role: TeamMember["role"]) => {
    await updateTeamMemberRoleApi(memberId, role);
    await refreshAll();
  };

  const updateIncidentStatus = async (
    incidentId: string,
    status: Incident["status"]
  ) => {
    await updateIncidentStatusApi(incidentId, status);
    await refreshAll();
  };

  const impersonateTenant = async (tenantId: string) => {
    const res = await startTenantImpersonation(tenantId);
    await refreshAll();
    return res.portal_url;
  };

  const toggleTenantStatus = async (tenantId: string) => {
    const t = state.tenants.find((x) => x.id === tenantId);
    const nextStatus = t?.status === "suspended" ? "active" : "suspended";
    await updateTenantAccountStatus(
      tenantId,
      nextStatus,
      `Account status updated to ${nextStatus} via Control Plane.`
    );
    await refreshAll();
  };

  const saveQuote = async (payload: {
    targetName: string;
    billingCycle: "monthly" | "yearly";
    outlets: number;
    discountPct: number;
    modules: string[];
    monthlyTotalInr: number;
    yearlyTotalInr: number;
  }) => {
    await createQuoteApi({
      target_name: payload.targetName,
      billing_cycle: payload.billingCycle,
      outlets: payload.outlets,
      discount_pct: payload.discountPct,
      modules: payload.modules,
      monthly_total_minor: Math.round(payload.monthlyTotalInr * 100),
      yearly_total_minor: Math.round(payload.yearlyTotalInr * 100),
    });
    await refreshAll();
  };

  return (
    <ControlPlaneContext.Provider
      value={{
        state,
        isAuthenticated: Boolean(state.session),
        isLoading,
        apiError,
        refreshAll,
        signIn,
        signOut,
        addLead,
        updateLeadStage,
        activatePilotAccount,
        replayWebhook,
        toggleFeatureFlag,
        updateFlagRollout,
        inviteTeamMember,
        updateMemberRole,
        updateIncidentStatus,
        impersonateTenant,
        toggleTenantStatus,
        saveQuote,
      }}
    >
      {children}
    </ControlPlaneContext.Provider>
  );
}

export function useControlPlane() {
  const ctx = useContext(ControlPlaneContext);
  if (!ctx) {
    throw new Error("useControlPlane must be used within ControlPlaneProvider");
  }
  return ctx;
}
