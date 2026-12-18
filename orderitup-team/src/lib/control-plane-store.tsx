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
  fetchTerminals,
  fetchQuotes,
  fetchWebhookEvents,
  getStoredAdminEmail,
  getStoredAdminToken,
  inviteTeamMemberApi,
  loginPlatformAdmin,
  redeemPilotInvitation,
  retryWebhookEvent,
  revokePilotInvitationForLead,
  startTenantImpersonation,
  submitPublicPilotRequest,
  updateFeatureCatalogItem,
  updateIncidentStatusApi,
  updatePilotRequestStatus,
  updateTeamMemberRoleApi,
  updateTenantAccountStatus,
} from "@/lib/cloud-api";

export type LeadStage = "new" | "qualified" | "quote_sent" | "pilot_approved" | "converted" | "declined" | "closed";

export interface Lead {
  id: string;
  restaurantName: string;
  city: string;
  country: string;
  restaurantType: string;
  ownerName: string;
  email: string;
  phone: string;
  outlets: number | null;
  terminals: number | null;
  stage: LeadStage;
  modules: string[];
  estimatedMrr: number | null;
  createdAt: string;
  updatedAt?: string;
  notes: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  invitationStatus?: "active" | "redeemed" | "revoked" | "expired" | null;
  invitationExpiresAt?: string | null;
  provisionedOrgId?: string | null;
  inviteToken?: string;
  inviteUrl?: string;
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

export interface SavedQuote {
  id: string;
  targetName: string;
  leadId?: string | null;
  organizationId?: string | null;
  billingCycle: "monthly" | "yearly";
  outlets: number;
  discountPct: number;
  modules: string[];
  monthlyTotalInr: number;
  yearlyTotalInr: number;
  status: string;
  createdBy: string;
  createdAt: string;
}

export interface TerminalFleetNode extends TerminalNode {
  orgId: string;
  orgName: string;
}

export interface OverviewSummary {
  totalOrgs: number;
  activeOrgs: number;
  suspendedOrgs: number;
  trialOrgs: number;
  expiringTrials7d: number;
  newPilotRequests: number;
  totalBranches: number;
  totalTerminals: number;
  orders30d: number;
  mrrInr: number;
  gmvInr: number;
  dailyGmvSeries: { day: string; orders: number; gmv: number }[];
  mrrByPlan: { planCode: string; amountInr: number }[];
}

interface ControlPlaneState {
  session: AdminSession | null;
  overview: OverviewSummary;
  leads: Lead[];
  tenants: Tenant[];
  terminals: TerminalFleetNode[];
  quotes: SavedQuote[];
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
    activeOrgs: 0,
    suspendedOrgs: 0,
    trialOrgs: 0,
    expiringTrials7d: 0,
    newPilotRequests: 0,
    totalBranches: 0,
    totalTerminals: 0,
    orders30d: 0,
    mrrInr: 0,
    gmvInr: 0,
    dailyGmvSeries: [],
    mrrByPlan: [],
  },
  leads: [],
  tenants: [],
  terminals: [],
  quotes: [],
  invoices: [],
  webhooks: [],
  auditLogs: [],
  plans: [],
  featureFlags: [],
  teamMembers: [],
  incidents: [],
};

function mapBackendPilotStatus(status: string, provisionedOrgId?: string | null): LeadStage {
  if (provisionedOrgId) return "converted";
  const s = (status || "").toLowerCase();
  if (s === "approved" || s === "invited") return "pilot_approved";
  if (s === "converted") return "converted";
  if (s === "declined") return "declined";
  if (s === "closed") return "closed";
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
    case "declined":
      return "declined";
    case "closed":
    case "converted":
      return "closed";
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
    businessType: "restaurant" | "cafe" | "qsr" | "bar" | "other";
    outlets: number;
    modules: string[];
    consent: boolean;
    idempotencyKey?: string;
  }) => Promise<string>;
  updateLeadStage: (leadId: string, stage: LeadStage, reason?: string, adminNotes?: string) => Promise<{ inviteToken?: string }>;
  generateLeadInvitation: (leadId: string) => Promise<{ token: string; expiresAt: string; url?: string }>;
  revokeLeadInvitation: (leadId: string) => Promise<void>;
  activatePilotAccount: (params: {
    token: string;
    password: string;
    timezone: string;
  }) => Promise<{ id: string; name: string }>;
  replayWebhook: (webhookId: string) => Promise<void>;
  toggleFeatureFlag: (key: string) => Promise<void>;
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
  const [generatedInvites, setGeneratedInvites] = useState<
    Record<string, { token: string; expiresAt: string; url?: string }>
  >({});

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
        terminalsRes,
        quotesRes,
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
        fetchTerminals(),
        fetchQuotes(),
      ]);

      const overviewData = overviewRes.status === "fulfilled" ? overviewRes.value : null;
      const inrMrr =
        overviewData?.monthly_recurring_revenue_by_currency?.find((c) => c.currency === "INR")
          ?.amount ?? 0;
      const inrGmv =
        overviewData?.last_30_days?.gross_merchandise_value_by_currency?.find(
          (c) => c.currency === "INR"
        )?.amount ?? 0;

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

      const featurePriceMap = new Map(featureFlags.map((f) => [f.key, f.monthlyAddonPrice]));
      const baseMonthly = catalogRes.status === "fulfilled"
        ? Number(catalogRes.value.base_monthly_minor || 49900) / 100
        : 499;

      const leads: Lead[] =
        leadsRes.status === "fulfilled"
          ? (leadsRes.value.requests || []).map((r: any) => {
              let mods: string[] = [];
              try {
                mods = JSON.parse(r.requested_features_json || "[]");
              } catch {
                mods = [];
              }
              const parsedMods = Array.isArray(mods) ? mods : [];
              const outletCount =
                typeof r.outlet_count === "number" && r.outlet_count > 0
                  ? r.outlet_count
                  : null;
              const addonSum = parsedMods.reduce(
                (sum, key) => sum + (featurePriceMap.get(key) ?? 0),
                0
              );
              const estimatedMrr =
                outletCount !== null ? (baseMonthly + addonSum) * outletCount : null;
              const genInvite = generatedInvites[r.id];
              return {
                id: r.id,
                restaurantName: r.restaurant_name,
                city: r.city || "—",
                country: r.country || "IN",
                restaurantType: r.restaurant_type || "other",
                ownerName: r.contact_name,
                email: r.email,
                phone: r.phone || "",
                outlets: outletCount,
                terminals: outletCount !== null ? outletCount * 2 : null,
                stage: mapBackendPilotStatus(r.status, r.provisioned_organization_id),
                modules: parsedMods,
                estimatedMrr,
                createdAt: r.created_at ? new Date(r.created_at).toLocaleString() : "Recent",
                updatedAt: r.updated_at ? new Date(r.updated_at).toLocaleString() : undefined,
                notes: r.admin_notes || r.message || "",
                reviewedBy: r.reviewed_by || null,
                reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toLocaleString() : null,
                invitationStatus: r.invitation_status || null,
                invitationExpiresAt: r.invitation_expires_at || genInvite?.expiresAt || null,
                provisionedOrgId: r.provisioned_organization_id || null,
                inviteToken: r.invitation_status === "revoked" || r.invitation_status === "redeemed"
                  ? undefined
                  : genInvite?.token,
                inviteUrl: genInvite?.url,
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
              includedTerminals: Number(p.entitlements?.max_terminals || p.entitlements?.maxTerminals || 2),
              activeOrgs: tenants.filter(
                (t) => t.plan.toLowerCase() === String(p.code).toLowerCase()
              ).length,
              features: Object.keys(p.entitlements || {}).filter(
                (k) => p.entitlements[k] === true
              ),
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

      const terminals: TerminalFleetNode[] =
        terminalsRes.status === "fulfilled"
          ? (terminalsRes.value.terminals || []).map((n: any) => {
              const seenMs = n.last_seen_at ? new Date(n.last_seen_at).getTime() : 0;
              const isRecent = seenMs > 0 && Date.now() - seenMs < 24 * 60 * 60 * 1000;
              return {
                id: n.id,
                name: n.terminal_name || n.id,
                orgId: n.organization_id,
                orgName: n.organization_name || n.organization_id,
                branch: n.branch_name || n.branch_id || "Main",
                version: n.app_version || "unknown",
                status: isRecent ? "online" : "offline",
                lastHeartbeat: n.last_seen_at
                  ? new Date(n.last_seen_at).toLocaleString()
                  : "Never",
                offlineQueue: 0,
              };
            })
          : [];

      const quotes: SavedQuote[] =
        quotesRes.status === "fulfilled"
          ? (quotesRes.value.quotes || []).map((q: any) => {
              let mods: string[] = [];
              try {
                mods = JSON.parse(q.modules_json || "[]");
              } catch {
                mods = [];
              }
              return {
                id: q.id,
                targetName: q.target_name,
                leadId: q.lead_id || null,
                organizationId: q.organization_id || null,
                billingCycle: q.billing_cycle === "monthly" ? "monthly" : "yearly",
                outlets: Number(q.outlets || 1),
                discountPct: Number(q.discount_pct || 0),
                modules: Array.isArray(mods) ? mods : [],
                monthlyTotalInr: Number(q.monthly_total_minor || 0) / 100,
                yearlyTotalInr: Number(q.yearly_total_minor || 0) / 100,
                status: q.status || "sent",
                createdBy: q.created_by || "",
                createdAt: q.created_at ? new Date(q.created_at).toLocaleString() : "",
              };
            })
          : [];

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
          activeOrgs: overviewData?.tenants?.active ?? tenants.filter((t) => t.status === "active").length,
          suspendedOrgs: overviewData?.tenants?.suspended ?? tenants.filter((t) => t.status === "suspended").length,
          trialOrgs: overviewData?.tenants?.trial ?? 0,
          expiringTrials7d: overviewData?.tenants?.expiring_trials_7d ?? 0,
          newPilotRequests: overviewData?.new_pilot_requests ?? leads.filter((l) => l.stage === "new").length,
          totalBranches: overviewData?.infrastructure?.branches ?? 0,
          totalTerminals: overviewData?.infrastructure?.terminals ?? 0,
          orders30d: overviewData?.last_30_days?.orders ?? 0,
          mrrInr: inrMrr,
          gmvInr: inrGmv,
          dailyGmvSeries: overviewData?.last_30_days?.daily_series ?? [],
          mrrByPlan: (overviewData?.mrr_by_plan ?? []).map((p) => ({
            planCode: p.plan_code,
            amountInr: p.amount,
          })),
        },
        leads,
        tenants,
        terminals,
        quotes,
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
  }, [generatedInvites]);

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
    businessType: "restaurant" | "cafe" | "qsr" | "bar" | "other";
    outlets: number;
    modules: string[];
    consent: boolean;
    idempotencyKey?: string;
  }) => {
    const res = await submitPublicPilotRequest(
      {
        contact_name: input.contactName,
        restaurant_name: input.restaurantName,
        email: input.email,
        phone: input.phone || undefined,
        city: input.city || undefined,
        country: input.country,
        restaurant_type: input.businessType,
        outlet_count: input.outlets,
        requested_features: input.modules,
        consent: input.consent,
      },
      input.idempotencyKey
    );
    if (getStoredAdminToken()) {
      await refreshAll();
    }
    return res.request?.id || "submitted";
  };

  const generateLeadInvitation = async (leadId: string) => {
    const res = await createPilotInvitationForLead(leadId);
    const info = {
      token: res.invitation.token,
      expiresAt: res.invitation.expires_at,
      url: res.invitation.url,
    };
    setGeneratedInvites((prev) => ({ ...prev, [leadId]: info }));
    await refreshAll();
    return info;
  };

  const revokeLeadInvitation = async (leadId: string) => {
    await revokePilotInvitationForLead(leadId);
    setGeneratedInvites((prev) => {
      const next = { ...prev };
      delete next[leadId];
      return next;
    });
    await refreshAll();
  };

  const updateLeadStage = async (
    leadId: string,
    stage: LeadStage,
    reason = "Updated pipeline stage from Order It Up Control Plane.",
    adminNotes?: string
  ) => {
    await updatePilotRequestStatus(leadId, {
      status: mapStageToBackend(stage),
      ...(adminNotes !== undefined ? { admin_notes: adminNotes } : {}),
      reason,
    });
    let inviteToken: string | undefined;
    if (stage === "pilot_approved") {
      try {
        const res = await createPilotInvitationForLead(leadId);
        inviteToken = res.invitation.token;
        setGeneratedInvites((prev) => ({
          ...prev,
          [leadId]: {
            token: res.invitation.token,
            expiresAt: res.invitation.expires_at,
            url: res.invitation.url,
          },
        }));
      } catch {
        // Invitation may already exist or request may already be provisioned
      }
    }
    await refreshAll();
    return { inviteToken };
  };

  const activatePilotAccount = async (params: {
    token: string;
    password: string;
    timezone: string;
  }) => {
    const res = await redeemPilotInvitation(params);
    if (getStoredAdminToken()) {
      await refreshAll();
    }
    const org = res.tenant || res.organization;
    return {
      id: org?.id || "provisioned",
      name: org?.name || "Restaurant Workspace",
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
        generateLeadInvitation,
        revokeLeadInvitation,
        activatePilotAccount,
        replayWebhook,
        toggleFeatureFlag,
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
