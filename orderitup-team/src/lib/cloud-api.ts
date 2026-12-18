const DEFAULT_CLOUD_API_URL = "https://orderitup-cloud-api.narayaaana11.workers.dev";
const DEFAULT_LANDING_URL = "https://orderitup.pages.dev";
const DEFAULT_APP_URL = "https://orderitup-app.pages.dev";

const TOKEN_STORAGE_KEY = "oiu_platform_admin_jwt";
const ADMIN_EMAIL_KEY = "oiu_platform_admin_email";

export function getCloudApiUrl(): string {
  return (
    process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL || DEFAULT_CLOUD_API_URL
  ).replace(/\/+$/, "");
}

export function getLandingUrl(path = ""): string {
  const base = (
    process.env.NEXT_PUBLIC_OIU_LANDING_URL || DEFAULT_LANDING_URL
  ).replace(/\/+$/, "");
  if (!path) return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function getAppUrl(path = ""): string {
  const base = (
    process.env.NEXT_PUBLIC_OIU_APP_URL || DEFAULT_APP_URL
  ).replace(/\/+$/, "");
  if (!path) return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function getStoredAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function getStoredAdminEmail(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ADMIN_EMAIL_KEY);
}

export function setStoredAdminSession(token: string, email: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  window.localStorage.setItem(ADMIN_EMAIL_KEY, email);
}

export function clearStoredAdminSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  window.localStorage.removeItem(ADMIN_EMAIL_KEY);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {}
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has("Content-Type") && rest.body) {
    reqHeaders.set("Content-Type", "application/json");
  }
  if (auth) {
    const token = getStoredAdminToken();
    if (!token) {
      throw new ApiError("Not authenticated", 401, "NO_TOKEN");
    }
    reqHeaders.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${getCloudApiUrl()}${path}`, {
    ...rest,
    headers: reqHeaders,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && auth) {
      clearStoredAdminSession();
    }
    throw new ApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.code
    );
  }
  return data as T;
}

export async function loginPlatformAdmin(email: string, password: string) {
  const res = await apiRequest<{
    token: string;
    admin: { email: string; role: string };
    expires_in: number;
  }>("/api/platform-admin/login", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ email, password }),
  });
  setStoredAdminSession(res.token, res.admin.email);
  return res;
}

export async function fetchPlatformAdminMe() {
  return apiRequest<{ admin: { email: string; role: string } }>(
    "/api/platform-admin/me"
  );
}

export async function fetchOverview() {
  return apiRequest<{
    generated_at: string;
    tenants: {
      total: number;
      active: number;
      suspended: number;
      closed: number;
      trial: number;
      expiring_trials_7d?: number;
    };
    new_pilot_requests?: number;
    infrastructure: { branches: number; terminals: number; active_users: number };
    last_30_days: {
      orders: number;
      gross_merchandise_value_by_currency: { currency: string; amount: number; orders: number }[];
      daily_series?: { day: string; orders: number; gmv: number }[];
    };
    monthly_recurring_revenue_by_currency: { currency: string; amount_minor: number; amount: number }[];
    mrr_by_plan?: { plan_code: string; amount_minor: number; amount: number }[];
  }>("/api/platform-admin/overview");
}

export async function fetchTerminals() {
  return apiRequest<{ terminals: any[] }>("/api/platform-admin/terminals");
}

export async function fetchPilotRequests() {
  return apiRequest<{ requests: any[] }>("/api/platform-admin/pilot-requests?limit=100");
}

export async function updatePilotRequestStatus(
  id: string,
  payload: { status: string; admin_notes?: string; reason: string }
) {
  return apiRequest<{ request: any }>(
    `/api/platform-admin/pilot-requests/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(payload) }
  );
}

export async function createPilotInvitationForLead(id: string) {
  return apiRequest<{
    ok: boolean;
    invitation: {
      id: string;
      token: string;
      expires_at: string;
      path: string;
      delivery: string;
      url?: string;
    };
    message: string;
  }>(
    `/api/platform-admin/pilot-requests/${encodeURIComponent(id)}/invitation`,
    { method: "POST" }
  );
}

export async function revokePilotInvitationForLead(id: string) {
  return apiRequest<{ ok: boolean; revoked_count: number; audit_id: string }>(
    `/api/platform-admin/pilot-requests/${encodeURIComponent(id)}/invitation`,
    { method: "DELETE" }
  );
}

export interface PublicPilotRequestPayload {
  contact_name: string;
  restaurant_name: string;
  email: string;
  phone?: string;
  city?: string;
  country: string;
  restaurant_type: "restaurant" | "cafe" | "qsr" | "bar" | "other";
  outlet_count: number;
  requested_features?: string[];
  consent: boolean;
}

export async function submitPublicPilotRequest(
  payload: PublicPilotRequestPayload,
  idempotencyKey?: string
) {
  const headers: Record<string, string> = {};
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  return apiRequest<{ ok?: boolean; request?: { id: string }; message?: string }>(
    "/api/pilot-requests",
    {
      method: "POST",
      auth: false,
      headers,
      body: JSON.stringify(payload),
    }
  );
}

export async function redeemPilotInvitation(payload: {
  token: string;
  password: string;
  timezone: string;
}) {
  return apiRequest<{
    tenant?: { id: string; name: string; timezone?: string };
    organization?: { id: string; name: string };
    token?: string;
  }>(
    "/api/pilot-invitations/redeem",
    {
      method: "POST",
      auth: false,
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchTenants() {
  return apiRequest<{ tenants: any[] }>("/api/platform-admin/tenants?limit=100");
}

export async function fetchTenantDetail(id: string) {
  return apiRequest<{
    tenant: any;
    entitlements: any;
    quote: any;
    branches: any[];
    terminals: any[];
    users: any[];
  }>(`/api/platform-admin/tenants/${encodeURIComponent(id)}`);
}

export async function updateTenantAccountStatus(
  id: string,
  accountStatus: "active" | "suspended",
  reason: string
) {
  return apiRequest<{ ok: boolean }>(
    `/api/platform-admin/tenants/${encodeURIComponent(id)}/account-status`,
    {
      method: "PATCH",
      body: JSON.stringify({ account_status: accountStatus, reason }),
    }
  );
}

export async function startTenantImpersonation(id: string) {
  return apiRequest<{
    ok: boolean;
    audit_id: string;
    tenant_id: string;
    tenant_name: string;
    portal_url: string;
  }>(`/api/platform-admin/tenants/${encodeURIComponent(id)}/impersonate`, {
    method: "POST",
  });
}

export async function fetchPlans() {
  return apiRequest<{ plans: any[] }>("/api/platform-admin/plans");
}

export async function fetchFeatureCatalog() {
  return apiRequest<{
    base_monthly_minor: number;
    extra_terminal_monthly_minor: number;
    annual_billing_months: number;
    core_included: string[];
    features: any[];
  }>("/api/platform-admin/feature-catalog");
}

export async function updateFeatureCatalogItem(
  key: string,
  payload: { monthly_price_minor: number; is_active: boolean; reason: string }
) {
  return apiRequest<{ ok: boolean; feature: any }>(
    `/api/platform-admin/feature-catalog/${encodeURIComponent(key)}`,
    { method: "PATCH", body: JSON.stringify(payload) }
  );
}

export async function fetchWebhookEvents() {
  return apiRequest<{ events: any[] }>(
    "/api/platform-admin/billing/webhook-events?limit=50"
  );
}

export async function retryWebhookEvent(id: string, reason: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/platform-admin/billing/webhook-events/${encodeURIComponent(id)}/retry`,
    { method: "POST", body: JSON.stringify({ reason }) }
  );
}

export async function fetchInvoices() {
  return apiRequest<{ invoices: any[] }>("/api/platform-admin/invoices");
}

export async function fetchAuditLogs() {
  return apiRequest<{ logs: any[] }>("/api/platform-admin/audit-logs?limit=100");
}

export async function fetchTeamMembers() {
  return apiRequest<{ members: any[] }>("/api/platform-admin/team");
}

export async function inviteTeamMemberApi(payload: {
  name: string;
  email: string;
  role: string;
}) {
  return apiRequest<{ ok: boolean; member: any }>("/api/platform-admin/team", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateTeamMemberRoleApi(id: string, role: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/platform-admin/team/${encodeURIComponent(id)}/role`,
    { method: "PATCH", body: JSON.stringify({ role }) }
  );
}

export async function fetchQuotes() {
  return apiRequest<{ quotes: any[] }>("/api/platform-admin/quotes");
}

export async function createQuoteApi(payload: {
  target_name: string;
  lead_id?: string | null;
  organization_id?: string | null;
  billing_cycle: "monthly" | "yearly";
  outlets: number;
  discount_pct: number;
  modules: string[];
  monthly_total_minor: number;
  yearly_total_minor: number;
}) {
  return apiRequest<{ ok: boolean; id: string }>("/api/platform-admin/quotes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchIncidents() {
  return apiRequest<{
    stale_terminals: any[];
    failed_webhooks: any[];
    restricted_organizations: any[];
    incident_overrides?: Record<string, string>;
  }>("/api/platform-admin/incidents");
}

export async function updateIncidentStatusApi(
  incidentId: string,
  status: "investigating" | "identified" | "resolved"
) {
  return apiRequest<{ ok: boolean }>(
    `/api/platform-admin/incidents/${encodeURIComponent(incidentId)}`,
    { method: "PATCH", body: JSON.stringify({ status }) }
  );
}
