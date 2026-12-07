"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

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
  category: "Core POS" | "Hardware" | "Integrations" | "Cloud & AI";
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

interface ControlPlaneState {
  session: AdminSession | null;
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

const STORAGE_KEY = "oiu_control_plane_v1";

const INITIAL_STATE: ControlPlaneState = {
  session: {
    email: "arjun@orderitup.io",
    name: "Arjun Kapoor",
    role: "Founder • Superadmin",
    initials: "AK",
    signedInAt: "2026-12-07T09:15:00Z",
  },
  leads: [
    {
      id: "lead_01",
      restaurantName: "Spice Garden Bistro",
      city: "Bengaluru",
      ownerName: "Vikramaditya Rao",
      email: "founder@spicegardenbistro.in",
      phone: "+91 98450 11223",
      outlets: 2,
      terminals: 4,
      stage: "pilot_approved",
      modules: ["offline-pos", "kds-routing", "gst-billing", "escpos-print"],
      estimatedMrr: 4998,
      createdAt: "2 hours ago",
      notes: "Approved for 14-day pilot; yearly 2 months free bundle.",
      inviteToken: "inv_sgb_8942a",
    },
    {
      id: "lead_02",
      restaurantName: "Malabar Coast Kitchen",
      city: "Kochi",
      ownerName: "Meera Nair",
      email: "meera@malabarcoast.in",
      phone: "+91 98951 44556",
      outlets: 3,
      terminals: 6,
      stage: "quote_sent",
      modules: ["offline-pos", "kds-routing", "aggregator-sync", "gst-billing"],
      estimatedMrr: 7497,
      createdAt: "5 hours ago",
      notes: "Waiting on franchise partner sign-off for 3 branches.",
    },
    {
      id: "lead_03",
      restaurantName: "Tandoor & Taproom",
      city: "Pune",
      ownerName: "Rohan Deshmukh",
      email: "rohan@tandoortaproom.com",
      phone: "+91 97650 88210",
      outlets: 1,
      terminals: 3,
      stage: "qualified",
      modules: ["offline-pos", "qr-ordering", "kds-routing", "escpos-print"],
      estimatedMrr: 2999,
      createdAt: "1 day ago",
      notes: "Needs dual thermal printer setup for bar + kitchen.",
    },
    {
      id: "lead_04",
      restaurantName: "Dilli Chaat Co.",
      city: "New Delhi",
      ownerName: "Kabir Malhotra",
      email: "kabir@dillichaat.in",
      phone: "+91 98110 33491",
      outlets: 5,
      terminals: 10,
      stage: "new",
      modules: ["offline-pos", "aggregator-sync", "inventory-sync", "multi-branch"],
      estimatedMrr: 12495,
      createdAt: "1 day ago",
      notes: "Inbound from landing page feature configurator.",
    },
    {
      id: "lead_05",
      restaurantName: "Odisha Coastal Grill",
      city: "Bhubaneswar",
      ownerName: "Subham Mohanty",
      email: "subham@odishagrill.in",
      phone: "+91 94370 19822",
      outlets: 1,
      terminals: 2,
      stage: "converted",
      modules: ["offline-pos", "gst-billing", "escpos-print"],
      estimatedMrr: 1999,
      createdAt: "4 days ago",
      notes: "Live in production on Starter plan.",
    },
  ],
  tenants: [
    {
      id: "org_spiceroute_01",
      name: "Spice Route Kitchens",
      city: "Bengaluru",
      plan: "Enterprise",
      status: "active",
      branches: 4,
      terminals: 9,
      onlineTerminals: 9,
      mrr: 12000,
      gmv30d: 642800,
      orders30d: 4820,
      lastActive: "2 mins ago",
      createdAt: "94 days ago",
      ownerName: "Siddharth Menon",
      ownerEmail: "siddharth@spiceroute.in",
      timezone: "Asia/Kolkata",
      d1DatabaseId: "d1_prod_spiceroute_99a1",
      modules: ["offline-pos", "kds-routing", "gst-billing", "escpos-print", "aggregator-sync", "multi-branch"],
      terminalNodes: [
        { id: "TERM-BLR-01", name: "Indiranagar Main Counter", branch: "Indiranagar", version: "v2.4.1", status: "online", lastHeartbeat: "18s ago", offlineQueue: 0 },
        { id: "TERM-BLR-02", name: "Indiranagar Bar POS", branch: "Indiranagar", version: "v2.4.1", status: "online", lastHeartbeat: "22s ago", offlineQueue: 0 },
        { id: "TERM-BLR-03", name: "Koramangala Billing 1", branch: "Koramangala", version: "v2.4.1", status: "online", lastHeartbeat: "12s ago", offlineQueue: 0 },
        { id: "TERM-BLR-04", name: "Jayanagar Express", branch: "Jayanagar", version: "v2.4.0", status: "syncing", lastHeartbeat: "1m ago", offlineQueue: 3 },
      ],
    },
    {
      id: "org_thirdwave_04",
      name: "Third Wave Brew Co.",
      city: "Mumbai",
      plan: "Growth",
      status: "active",
      branches: 3,
      terminals: 6,
      onlineTerminals: 6,
      mrr: 5997,
      gmv30d: 418500,
      orders30d: 3640,
      lastActive: "18 mins ago",
      createdAt: "62 days ago",
      ownerName: "Ananya Deshpande",
      ownerEmail: "ananya@thirdwavebrew.in",
      timezone: "Asia/Kolkata",
      d1DatabaseId: "d1_prod_thirdwave_44c2",
      modules: ["offline-pos", "kds-routing", "qr-ordering", "gst-billing"],
      terminalNodes: [
        { id: "TERM-BOM-01", name: "Bandra West Counter", branch: "Bandra", version: "v2.4.1", status: "online", lastHeartbeat: "40s ago", offlineQueue: 0 },
        { id: "TERM-BOM-02", name: "Lower Parel Kiosk", branch: "Lower Parel", version: "v2.4.1", status: "online", lastHeartbeat: "55s ago", offlineQueue: 0 },
      ],
    },
    {
      id: "org_nawabs_09",
      name: "Nawab's Biryani House",
      city: "Hyderabad",
      plan: "Trial",
      status: "trial",
      branches: 1,
      terminals: 2,
      onlineTerminals: 1,
      mrr: 0,
      gmv30d: 189400,
      orders30d: 1410,
      lastActive: "32 mins ago",
      createdAt: "10 days ago",
      trialDaysLeft: 4,
      ownerName: "Farhan Qureshi",
      ownerEmail: "farhan@nawabsbiryani.in",
      timezone: "Asia/Kolkata",
      d1DatabaseId: "d1_trial_nawabs_12f8",
      modules: ["offline-pos", "kds-routing", "escpos-print"],
      terminalNodes: [
        { id: "TERM-HYD-01", name: "Jubilee Hills Main", branch: "Jubilee Hills", version: "v2.4.1", status: "online", lastHeartbeat: "1m ago", offlineQueue: 0 },
        { id: "TERM-HYD-02", name: "Jubilee Hills Takeaway", branch: "Jubilee Hills", version: "v2.3.9", status: "offline", lastHeartbeat: "28m ago", offlineQueue: 14 },
      ],
    },
    {
      id: "org_bistro24_12",
      name: "Bistro 24x7",
      city: "Delhi NCR",
      plan: "Growth",
      status: "active",
      branches: 2,
      terminals: 4,
      onlineTerminals: 4,
      mrr: 4498,
      gmv30d: 312900,
      orders30d: 2890,
      lastActive: "1 hour ago",
      createdAt: "45 days ago",
      ownerName: "Nikhil Kapoor",
      ownerEmail: "nikhil@bistro24x7.com",
      timezone: "Asia/Kolkata",
      d1DatabaseId: "d1_prod_bistro24_77e3",
      modules: ["offline-pos", "aggregator-sync", "gst-billing", "escpos-print"],
      terminalNodes: [
        { id: "TERM-DEL-01", name: "CyberHub Counter", branch: "Gurugram", version: "v2.4.1", status: "online", lastHeartbeat: "2m ago", offlineQueue: 0 },
      ],
    },
    {
      id: "org_coastal_18",
      name: "Coastal Curry Express",
      city: "Kochi",
      plan: "Starter",
      status: "active",
      branches: 1,
      terminals: 1,
      onlineTerminals: 1,
      mrr: 1499,
      gmv30d: 142600,
      orders30d: 1120,
      lastActive: "3 hours ago",
      createdAt: "29 days ago",
      ownerName: "Joseph Mathew",
      ownerEmail: "joseph@coastalcurry.in",
      timezone: "Asia/Kolkata",
      d1DatabaseId: "d1_prod_coastal_31b0",
      modules: ["offline-pos", "gst-billing"],
      terminalNodes: [
        { id: "TERM-COK-01", name: "Fort Kochi Counter", branch: "Fort Kochi", version: "v2.4.1", status: "online", lastHeartbeat: "3m ago", offlineQueue: 0 },
      ],
    },
  ],
  invoices: [
    { id: "INV-2026-1042", orgId: "org_spiceroute_01", orgName: "Spice Route Kitchens", amount: 12000, status: "paid", dueDate: "2026-12-01", paidAt: "2026-12-01 09:14 IST", method: "Razorpay Autopay" },
    { id: "INV-2026-1041", orgId: "org_thirdwave_04", orgName: "Third Wave Brew Co.", amount: 5997, status: "paid", dueDate: "2026-12-01", paidAt: "2026-12-01 11:02 IST", method: "UPI Mandate" },
    { id: "INV-2026-1040", orgId: "org_bistro24_12", orgName: "Bistro 24x7", amount: 4498, status: "pending", dueDate: "2026-12-10", method: "Razorpay Link" },
    { id: "INV-2026-1039", orgId: "org_coastal_18", orgName: "Coastal Curry Express", amount: 1499, status: "overdue", dueDate: "2026-11-28", method: "Card •••• 4242" },
  ],
  webhooks: [
    {
      id: "wh_evt_99410",
      provider: "Razorpay",
      eventType: "invoice.payment_failed",
      orgName: "Coastal Curry Express",
      status: "failed",
      httpCode: 502,
      attempts: 3,
      timestamp: "2026-12-07 14:22:10 IST",
      errorMessage: "Upstream D1 write timeout during subscription state transition",
      payload: {
        event: "invoice.payment_failed",
        account_id: "acc_OIU_8821",
        payload: { invoice: { id: "INV-2026-1039", amount_due: 149900, currency: "INR", attempt_count: 3 } },
      },
      diffBefore: { subscription_status: "active", grace_period_until: null, dunning_attempts: 2 },
      diffAfter: { subscription_status: "past_due", grace_period_until: "2026-12-14T00:00:00Z", dunning_attempts: 3 },
    },
    {
      id: "wh_evt_99408",
      provider: "Swiggy",
      eventType: "order.status.updated",
      orgName: "Bistro 24x7",
      status: "failed",
      httpCode: 429,
      attempts: 2,
      timestamp: "2026-12-07 13:58:44 IST",
      errorMessage: "Aggregator rate limit exceeded on menu-sync callback",
      payload: {
        event: "order.status.updated",
        restaurant_id: "swg_bistro24_del",
        order_id: "SWG-8841209",
        state: "DISPATCHED",
      },
      diffBefore: { aggregator_state: "PREPARING", synced: false },
      diffAfter: { aggregator_state: "DISPATCHED", synced: true },
    },
    {
      id: "wh_evt_99395",
      provider: "Razorpay",
      eventType: "subscription.charged",
      orgName: "Spice Route Kitchens",
      status: "delivered",
      httpCode: 200,
      attempts: 1,
      timestamp: "2026-12-07 09:14:02 IST",
      payload: {
        event: "subscription.charged",
        subscription_id: "sub_spiceroute_ent",
        amount_paid: 1200000,
        currency: "INR",
      },
      diffBefore: { billing_cycle: "2026-11", invoice_paid: false },
      diffAfter: { billing_cycle: "2026-12", invoice_paid: true },
    },
  ],
  auditLogs: [
    {
      id: "aud_8821",
      timestamp: "2026-12-07 14:40:12 IST",
      actorName: "Arjun Kapoor",
      actorEmail: "arjun@orderitup.io",
      actorRole: "Founder • Superadmin",
      action: "pilot.invite_issued",
      target: "Spice Garden Bistro (lead_01)",
      targetType: "lead",
      severity: "info",
      ipAddress: "103.21.124.88",
      details: "Issued approved pilot invitation with Yearly 2 Months Free bundle.",
      beforeState: { stage: "quote_sent", inviteToken: null },
      afterState: { stage: "pilot_approved", inviteToken: "inv_sgb_8942a" },
    },
    {
      id: "aud_8820",
      timestamp: "2026-12-07 13:18:05 IST",
      actorName: "Priya Sharma",
      actorEmail: "priya@orderitup.io",
      actorRole: "Support Engineer",
      action: "tenant.impersonation_started",
      target: "Nawab's Biryani House (org_nawabs_09)",
      targetType: "tenant",
      severity: "warning",
      ipAddress: "103.21.124.91",
      details: "Read-only diagnostic session to inspect offline sync queue on TERM-HYD-02.",
      beforeState: { supportSessionActive: false },
      afterState: { supportSessionActive: true, scope: "read_only_diagnostics" },
    },
    {
      id: "aud_8819",
      timestamp: "2026-12-07 11:05:33 IST",
      actorName: "Arjun Kapoor",
      actorEmail: "arjun@orderitup.io",
      actorRole: "Founder • Superadmin",
      action: "feature_flag.updated",
      target: "ai_prep_time_forecast",
      targetType: "flag",
      severity: "info",
      ipAddress: "103.21.124.88",
      details: "Increased rollout percentage from 10% to 25% for Enterprise tier.",
      beforeState: { rolloutPct: 10, enabledGlobal: false },
      afterState: { rolloutPct: 25, enabledGlobal: false },
    },
    {
      id: "aud_8818",
      timestamp: "2026-12-07 09:15:00 IST",
      actorName: "Arjun Kapoor",
      actorEmail: "arjun@orderitup.io",
      actorRole: "Founder • Superadmin",
      action: "admin.session_created",
      target: "Control Plane D1 Auth",
      targetType: "auth",
      severity: "info",
      ipAddress: "103.21.124.88",
      details: "Hardware-backed session verified.",
    },
  ],
  plans: [
    {
      id: "plan_starter",
      name: "Starter",
      monthlyPrice: 1499,
      yearlyPrice: 14990,
      includedTerminals: 2,
      activeOrgs: 8,
      features: ["Offline-First POS", "ESC/POS Thermal Printing", "GST-Compliant Billing", "Local SQLite Backup"],
    },
    {
      id: "plan_growth",
      name: "Growth",
      monthlyPrice: 2999,
      yearlyPrice: 29990,
      includedTerminals: 5,
      activeOrgs: 10,
      features: ["Everything in Starter", "Kitchen Display System (KDS)", "Table QR Ordering", "Cloud D1 Sync & Reporting"],
    },
    {
      id: "plan_enterprise",
      name: "Enterprise",
      monthlyPrice: 5999,
      yearlyPrice: 59990,
      includedTerminals: 15,
      activeOrgs: 6,
      features: ["Everything in Growth", "Multi-Branch HQ Portal", "Swiggy & Zomato Sync", "Dedicated SLA & Audit Export"],
    },
  ],
  featureFlags: [
    {
      key: "offline_pos_core",
      name: "Offline-First POS Core",
      description: "Local SQLite billing engine with zero-internet resilience and automatic conflict-free sync.",
      category: "Core POS",
      enabledGlobal: true,
      rolloutPct: 100,
      monthlyAddonPrice: 999,
    },
    {
      key: "kds_kitchen_routing",
      name: "KDS & Station Routing",
      description: "Real-time LAN WebSocket kitchen display routing across Bar, Grill, and Tandoor stations.",
      category: "Core POS",
      enabledGlobal: true,
      rolloutPct: 100,
      monthlyAddonPrice: 799,
    },
    {
      key: "escpos_dual_print",
      name: "ESC/POS Dual-Printer Cut",
      description: "High-speed USB/LAN thermal printing with automatic cash drawer pulse and KOT split.",
      category: "Hardware",
      enabledGlobal: true,
      rolloutPct: 100,
      monthlyAddonPrice: 499,
    },
    {
      key: "aggregator_bridge",
      name: "Swiggy & Zomato Order Bridge",
      description: "Bi-directional menu sync and unified KOT ingestion for delivery aggregators.",
      category: "Integrations",
      enabledGlobal: false,
      rolloutPct: 60,
      monthlyAddonPrice: 1299,
    },
    {
      key: "ai_prep_time_forecast",
      name: "AI Prep-Time & Rush Forecast",
      description: "Predicts kitchen bottlenecks using historical 30-day KDS ticket completion telemetry.",
      category: "Cloud & AI",
      enabledGlobal: false,
      rolloutPct: 25,
      monthlyAddonPrice: 1499,
    },
  ],
  teamMembers: [
    {
      id: "usr_01",
      name: "Arjun Kapoor",
      email: "arjun@orderitup.io",
      initials: "AK",
      role: "Founder • Superadmin",
      status: "active",
      mfaEnabled: true,
      lastActive: "Just now",
    },
    {
      id: "usr_02",
      name: "Priya Sharma",
      email: "priya@orderitup.io",
      initials: "PS",
      role: "Support Engineer",
      status: "active",
      mfaEnabled: true,
      lastActive: "14 mins ago",
    },
    {
      id: "usr_03",
      name: "Raghavendra Iyer",
      email: "raghav@orderitup.io",
      initials: "RI",
      role: "Operations Lead",
      status: "active",
      mfaEnabled: true,
      lastActive: "1 hour ago",
    },
    {
      id: "usr_04",
      name: "Sneha Kulkarni",
      email: "sneha@orderitup.io",
      initials: "SK",
      role: "Billing & Finance",
      status: "active",
      mfaEnabled: false,
      lastActive: "Yesterday",
    },
  ],
  incidents: [
    {
      id: "INC-408",
      title: "Swiggy Menu-Sync Webhook Rate Limiting (HTTP 429)",
      source: "Swiggy",
      severity: "warning",
      status: "investigating",
      affectedOrgs: 3,
      startedAt: "24 mins ago",
      summary: "Elevated 429 responses from Swiggy partner gateway during lunch peak menu-availability updates.",
    },
    {
      id: "INC-407",
      title: "Offline Queue Backlog on TERM-HYD-02",
      source: "Terminal",
      severity: "warning",
      status: "identified",
      affectedOrgs: 1,
      startedAt: "28 mins ago",
      summary: "Nawab's Biryani House takeaway terminal lost Wi-Fi uplink; 14 local SQLite orders queued safely.",
    },
    {
      id: "INC-405",
      title: "Razorpay Invoice Webhook D1 Timeout",
      source: "Razorpay",
      severity: "resolved",
      status: "resolved",
      affectedOrgs: 1,
      startedAt: "3 hours ago",
      summary: "Automatic exponential backoff retry succeeded on attempt 4 for Coastal Curry Express.",
    },
  ],
};

interface ControlPlaneContextValue {
  state: ControlPlaneState;
  signIn: (email: string) => void;
  signOut: () => void;
  addLead: (lead: Omit<Lead, "id" | "createdAt" | "stage">) => Lead;
  updateLeadStage: (leadId: string, stage: LeadStage) => void;
  activatePilotAccount: (params: {
    restaurantName: string;
    ownerEmail: string;
    timezone: string;
  }) => Tenant;
  replayWebhook: (webhookId: string) => void;
  toggleFeatureFlag: (key: string) => void;
  updateFlagRollout: (key: string, pct: number) => void;
  inviteTeamMember: (name: string, email: string, role: TeamMember["role"]) => void;
  updateMemberRole: (memberId: string, role: TeamMember["role"]) => void;
  updateIncidentStatus: (incidentId: string, status: Incident["status"]) => void;
  impersonateTenant: (tenantId: string) => void;
  toggleTenantStatus: (tenantId: string) => void;
  addAuditEntry: (entry: Omit<AuditLogEntry, "id" | "timestamp">) => void;
  resetDemoState: () => void;
}

const ControlPlaneContext = createContext<ControlPlaneContextValue | null>(null);

export function ControlPlaneProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<ControlPlaneState>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          return JSON.parse(saved) as ControlPlaneState;
        }
      } catch {
        // Fallback to initial seed state
      }
    }
    return INITIAL_STATE;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  const nowIst = () => {
    const d = new Date();
    return d.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  };

  const addAuditEntry = (entry: Omit<AuditLogEntry, "id" | "timestamp">) => {
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          ...entry,
          id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
          timestamp: nowIst(),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const signIn = (email: string) => {
    const namePart = email.split("@")[0] || "Founder";
    const displayName = namePart
      .split(/[._-]/)
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(" ");
    const initials = displayName
      .split(" ")
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();

    setState((prev) => ({
      ...prev,
      session: {
        email,
        name: displayName || "Arjun Kapoor",
        role: "Founder • Superadmin",
        initials: initials || "AK",
        signedInAt: new Date().toISOString(),
      },
      auditLogs: [
        {
          id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
          timestamp: nowIst(),
          actorName: displayName || "Founder",
          actorEmail: email,
          actorRole: "Founder • Superadmin",
          action: "admin.session_created",
          target: "Control Plane D1 Auth",
          targetType: "auth",
          severity: "info",
          ipAddress: "103.21.124.88",
          details: "Signed into Order It Up Control Plane.",
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const signOut = () => {
    setState((prev) => ({
      ...prev,
      session: null,
    }));
  };

  const addLead = (leadInput: Omit<Lead, "id" | "createdAt" | "stage">): Lead => {
    const newLead: Lead = {
      ...leadInput,
      id: `lead_${Math.floor(100 + Math.random() * 900)}`,
      createdAt: "Just now",
      stage: "new",
    };
    setState((prev) => ({
      ...prev,
      leads: [newLead, ...prev.leads],
      auditLogs: [
        {
          id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
          timestamp: nowIst(),
          actorName: "Public Intake",
          actorEmail: leadInput.email,
          actorRole: "Prospective Merchant",
          action: "lead.request_submitted",
          target: `${leadInput.restaurantName} (${newLead.id})`,
          targetType: "lead",
          severity: "info",
          ipAddress: "49.36.112.14",
          details: `Submitted POS request for ${leadInput.outlets} outlet(s), ${leadInput.modules.length} modules.`,
        },
        ...prev.auditLogs,
      ],
    }));
    return newLead;
  };

  const updateLeadStage = (leadId: string, stage: LeadStage) => {
    setState((prev) => {
      const targetLead = prev.leads.find((l) => l.id === leadId);
      const token =
        stage === "pilot_approved" && !targetLead?.inviteToken
          ? `inv_${Math.random().toString(36).slice(2, 8)}`
          : targetLead?.inviteToken;

      return {
        ...prev,
        leads: prev.leads.map((l) =>
          l.id === leadId ? { ...l, stage, inviteToken: token } : l
        ),
        auditLogs: [
          {
            id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
            timestamp: nowIst(),
            actorName: prev.session?.name || "Arjun Kapoor",
            actorEmail: prev.session?.email || "arjun@orderitup.io",
            actorRole: prev.session?.role || "Founder • Superadmin",
            action: `lead.stage_${stage}`,
            target: `${targetLead?.restaurantName || leadId} (${leadId})`,
            targetType: "lead",
            severity: "info",
            ipAddress: "103.21.124.88",
            details: `Moved lead from ${targetLead?.stage || "unknown"} to ${stage}.`,
            beforeState: { stage: targetLead?.stage },
            afterState: { stage, inviteToken: token },
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const activatePilotAccount = ({
    restaurantName,
    ownerEmail,
    timezone,
  }: {
    restaurantName: string;
    ownerEmail: string;
    timezone: string;
  }): Tenant => {
    const newTenant: Tenant = {
      id: `org_${restaurantName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10)}_${Math.floor(10 + Math.random() * 89)}`,
      name: restaurantName,
      city: timezone.split("/")[1]?.replace("_", " ") || "Bengaluru",
      plan: "Trial",
      status: "trial",
      branches: 1,
      terminals: 2,
      onlineTerminals: 2,
      mrr: 0,
      gmv30d: 0,
      orders30d: 0,
      lastActive: "Just now",
      createdAt: "Just now",
      trialDaysLeft: 14,
      ownerName: ownerEmail.split("@")[0] || "Owner",
      ownerEmail,
      timezone,
      d1DatabaseId: `d1_trial_${Math.random().toString(36).slice(2, 8)}`,
      modules: ["offline-pos", "kds-routing", "gst-billing", "escpos-print"],
      terminalNodes: [
        {
          id: "TERM-NEW-01",
          name: "Main Billing Counter",
          branch: "Main Branch",
          version: "v2.4.1",
          status: "online",
          lastHeartbeat: "Just now",
          offlineQueue: 0,
        },
      ],
    };

    setState((prev) => ({
      ...prev,
      tenants: [newTenant, ...prev.tenants],
      leads: prev.leads.map((l) =>
        l.email.toLowerCase() === ownerEmail.toLowerCase()
          ? { ...l, stage: "converted" }
          : l
      ),
      auditLogs: [
        {
          id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
          timestamp: nowIst(),
          actorName: ownerEmail,
          actorEmail: ownerEmail,
          actorRole: "Restaurant Owner",
          action: "tenant.pilot_activated",
          target: `${restaurantName} (${newTenant.id})`,
          targetType: "tenant",
          severity: "info",
          ipAddress: "49.36.112.14",
          details: `Provisioned D1 workspace in ${timezone}.`,
        },
        ...prev.auditLogs,
      ],
    }));
    return newTenant;
  };

  const replayWebhook = (webhookId: string) => {
    setState((prev) => {
      const target = prev.webhooks.find((w) => w.id === webhookId);
      return {
        ...prev,
        webhooks: prev.webhooks.map((w) =>
          w.id === webhookId
            ? {
                ...w,
                status: "recovered",
                httpCode: 200,
                attempts: w.attempts + 1,
                errorMessage: undefined,
              }
            : w
        ),
        auditLogs: [
          {
            id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
            timestamp: nowIst(),
            actorName: prev.session?.name || "Arjun Kapoor",
            actorEmail: prev.session?.email || "arjun@orderitup.io",
            actorRole: prev.session?.role || "Founder • Superadmin",
            action: "webhook.manual_replay",
            target: `${webhookId} (${target?.provider || "Webhook"})`,
            targetType: "webhook",
            severity: "warning",
            ipAddress: "103.21.124.88",
            details: `Manually replayed ${target?.eventType} for ${target?.orgName} -> HTTP 200 OK.`,
            beforeState: { status: target?.status, httpCode: target?.httpCode },
            afterState: { status: "recovered", httpCode: 200 },
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const toggleFeatureFlag = (key: string) => {
    setState((prev) => {
      const flag = prev.featureFlags.find((f) => f.key === key);
      const nextEnabled = !flag?.enabledGlobal;
      return {
        ...prev,
        featureFlags: prev.featureFlags.map((f) =>
          f.key === key
            ? { ...f, enabledGlobal: nextEnabled, rolloutPct: nextEnabled ? 100 : f.rolloutPct }
            : f
        ),
        auditLogs: [
          {
            id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
            timestamp: nowIst(),
            actorName: prev.session?.name || "Arjun Kapoor",
            actorEmail: prev.session?.email || "arjun@orderitup.io",
            actorRole: prev.session?.role || "Founder • Superadmin",
            action: "feature_flag.toggled",
            target: key,
            targetType: "flag",
            severity: "info",
            ipAddress: "103.21.124.88",
            details: `Global flag ${key} set to ${nextEnabled ? "ENABLED" : "DISABLED"}.`,
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const updateFlagRollout = (key: string, pct: number) => {
    setState((prev) => ({
      ...prev,
      featureFlags: prev.featureFlags.map((f) =>
        f.key === key ? { ...f, rolloutPct: pct } : f
      ),
    }));
  };

  const inviteTeamMember = (name: string, email: string, role: TeamMember["role"]) => {
    const initials = name
      .split(" ")
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    setState((prev) => ({
      ...prev,
      teamMembers: [
        {
          id: `usr_${Math.floor(10 + Math.random() * 90)}`,
          name,
          email,
          initials: initials || "TM",
          role,
          status: "invited",
          mfaEnabled: false,
          lastActive: "Invite pending",
        },
        ...prev.teamMembers,
      ],
      auditLogs: [
        {
          id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
          timestamp: nowIst(),
          actorName: prev.session?.name || "Arjun Kapoor",
          actorEmail: prev.session?.email || "arjun@orderitup.io",
          actorRole: prev.session?.role || "Founder • Superadmin",
          action: "team.member_invited",
          target: `${email} (${role})`,
          targetType: "team",
          severity: "warning",
          ipAddress: "103.21.124.88",
          details: `Sent RBAC invitation to ${name} with role ${role}.`,
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const updateMemberRole = (memberId: string, role: TeamMember["role"]) => {
    setState((prev) => {
      const target = prev.teamMembers.find((m) => m.id === memberId);
      return {
        ...prev,
        teamMembers: prev.teamMembers.map((m) =>
          m.id === memberId ? { ...m, role } : m
        ),
        auditLogs: [
          {
            id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
            timestamp: nowIst(),
            actorName: prev.session?.name || "Arjun Kapoor",
            actorEmail: prev.session?.email || "arjun@orderitup.io",
            actorRole: prev.session?.role || "Founder • Superadmin",
            action: "team.role_changed",
            target: target?.email || memberId,
            targetType: "team",
            severity: "warning",
            ipAddress: "103.21.124.88",
            details: `Changed role from ${target?.role} to ${role}.`,
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const updateIncidentStatus = (incidentId: string, status: Incident["status"]) => {
    setState((prev) => ({
      ...prev,
      incidents: prev.incidents.map((inc) =>
        inc.id === incidentId
          ? {
              ...inc,
              status,
              severity: status === "resolved" ? "resolved" : inc.severity,
            }
          : inc
      ),
      auditLogs: [
        {
          id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
          timestamp: nowIst(),
          actorName: prev.session?.name || "Arjun Kapoor",
          actorEmail: prev.session?.email || "arjun@orderitup.io",
          actorRole: prev.session?.role || "Founder • Superadmin",
          action: `incident.status_${status}`,
          target: incidentId,
          targetType: "tenant",
          severity: status === "resolved" ? "info" : "warning",
          ipAddress: "103.21.124.88",
          details: `Updated incident ${incidentId} to ${status}.`,
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const impersonateTenant = (tenantId: string) => {
    const tenant = state.tenants.find((t) => t.id === tenantId);
    addAuditEntry({
      actorName: state.session?.name || "Arjun Kapoor",
      actorEmail: state.session?.email || "arjun@orderitup.io",
      actorRole: state.session?.role || "Founder • Superadmin",
      action: "tenant.impersonation_started",
      target: `${tenant?.name || tenantId} (${tenantId})`,
      targetType: "tenant",
      severity: "critical",
      ipAddress: "103.21.124.88",
      details: `Initiated audited support impersonation session for ${tenant?.ownerEmail || "owner"}.`,
    });
  };

  const toggleTenantStatus = (tenantId: string) => {
    setState((prev) => {
      const t = prev.tenants.find((x) => x.id === tenantId);
      const nextStatus: Tenant["status"] = t?.status === "suspended" ? "active" : "suspended";
      return {
        ...prev,
        tenants: prev.tenants.map((x) =>
          x.id === tenantId ? { ...x, status: nextStatus } : x
        ),
        auditLogs: [
          {
            id: `aud_${Math.floor(1000 + Math.random() * 9000)}`,
            timestamp: nowIst(),
            actorName: prev.session?.name || "Arjun Kapoor",
            actorEmail: prev.session?.email || "arjun@orderitup.io",
            actorRole: prev.session?.role || "Founder • Superadmin",
            action: `tenant.status_${nextStatus}`,
            target: `${t?.name || tenantId} (${tenantId})`,
            targetType: "tenant",
            severity: "critical",
            ipAddress: "103.21.124.88",
            details: `Changed tenant status from ${t?.status} to ${nextStatus}.`,
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const resetDemoState = () => {
    setState(INITIAL_STATE);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  };

  return (
    <ControlPlaneContext.Provider
      value={{
        state,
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
        addAuditEntry,
        resetDemoState,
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
