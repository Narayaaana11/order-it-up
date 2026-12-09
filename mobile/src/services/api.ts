import Constants from "expo-constants";
import type {
  AddonGroup,
  Branch,
  CashClosureRecord,
  CashShiftSession,
  Category,
  Customer,
  DashboardSummary,
  DiningTable,
  HeldOrder,
  InventoryIngredient,
  KitchenTicket,
  OrderRecord,
  Product,
  StaffUser,
} from "../types/pos";

export const DEFAULT_CLOUD_API_URL =
  process.env.EXPO_PUBLIC_CLOUD_API_URL ||
  (Constants.expoConfig?.extra?.cloudApiUrl as string | undefined) ||
  "https://orderitup-cloud-api.narayaaana11.workers.dev";

export const DEFAULT_CLOUD_WS_URL =
  process.env.EXPO_PUBLIC_CLOUD_WS_URL ||
  "wss://orderitup-cloud-api.narayaaana11.workers.dev";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 500, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

type TokenProvider = () => {
  token: string | null;
  baseUrl: string;
  branchId: string | null;
  onRefreshToken: (token: string, user: StaffUser) => Promise<void>;
  onAuthFailure: () => Promise<void>;
};

let tokenProvider: TokenProvider | null = null;

export function configureApiClient(provider: TokenProvider) {
  tokenProvider = provider;
}

function withBranchQuery(path: string, extraParams?: Record<string, string | undefined>): string {
  const branchId = tokenProvider?.().branchId || null;
  const [base, existingQs] = path.split("?");
  const params = new URLSearchParams(existingQs || "");
  if (branchId && !params.has("branch_id")) {
    params.set("branch_id", branchId);
  }
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      if (v) params.set(k, v);
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

async function request<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  retryOnAuth = true
): Promise<T> {
  const authConfig = tokenProvider?.();
  const baseUrl = (authConfig?.baseUrl || DEFAULT_CLOUD_API_URL).replace(/\/+$/, "");
  const token = authConfig?.token || null;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Requested-With": "OrderItUpMobile",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && retryOnAuth && token && path !== "/api/auth/refresh" && path !== "/api/auth/login") {
    try {
      const refreshed = await request<{ access_token?: string; token?: string; user?: StaffUser }>(
        "POST",
        "/api/auth/refresh",
        {},
        false
      );
      const nextToken = refreshed.access_token || refreshed.token;
      if (nextToken && refreshed.user && authConfig) {
        await authConfig.onRefreshToken(nextToken, refreshed.user);
        return request<T>(method, path, body, false);
      }
    } catch {
      await authConfig?.onAuthFailure();
    }
  }

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }

  if (!res.ok) {
    throw new ApiError(
      json?.error || json?.message || `Request failed (${res.status})`,
      res.status,
      json?.code
    );
  }

  return json as T;
}

export const apiService = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),

  // Health, Auth & Branches
  checkHealth: () => apiService.get<{ status: string; service?: string; engine?: string }>("/api/health"),

  login: (email: string, password: string) =>
    apiService.post<{ access_token?: string; token?: string; user: StaffUser }>("/api/auth/login", {
      email,
      password,
    }),

  me: () => apiService.get<{ user: StaffUser; tenant?: { business_name?: string; name?: string } }>("/api/auth/me"),

  logout: () => apiService.post<{ success: boolean }>("/api/auth/logout", {}),

  listBranches: () => apiService.get<{ branches?: Branch[] }>("/api/branches"),

  // Catalog & Products
  listProducts: () => apiService.get<{ products?: Product[] } | Product[]>("/api/products"),
  listCategories: () => apiService.get<{ categories?: Category[] } | Category[]>("/api/categories"),
  listAddonGroups: () => apiService.get<{ addon_groups?: AddonGroup[] }>("/api/addon-groups"),
  toggleProductAvailability: (id: string, isAvailable: boolean) =>
    apiService.patch<{ success: boolean }>(`/api/products/${id}`, { is_available: isAvailable }),
  createProduct: (payload: {
    name: string;
    price: number;
    sku?: string;
    category_id?: string | null;
    dietary_type?: "veg" | "non_veg" | "egg";
    tags?: string[];
    is_available?: boolean;
  }) => apiService.post<{ product?: Product; id?: string }>("/api/products", payload),
  updateProduct: (
    id: string,
    payload: {
      name?: string;
      price?: number;
      sku?: string | null;
      category_id?: string | null;
      dietary_type?: "veg" | "non_veg" | "egg";
      tags?: string[];
      is_available?: boolean;
    }
  ) => apiService.put<{ success?: boolean; product?: Product }>(`/api/products/${id}`, payload),
  deleteProduct: (id: string) =>
    apiService.delete<{ success?: boolean }>(`/api/products/${id}`),

  // Orders & Held Orders
  listOrders: (status?: string) =>
    apiService.get<{ orders?: OrderRecord[] } | OrderRecord[]>(
      withBranchQuery("/api/orders", status && status !== "all" ? { status } : undefined)
    ),

  createOrder: (payload: Record<string, unknown>) =>
    apiService.post<{ order?: OrderRecord; id?: string }>("/api/orders", {
      branch_id: tokenProvider?.().branchId || undefined,
      ...payload,
    }),

  recordPayment: (
    orderId: string,
    payload: { method: string; amount: number; reference?: string; external_reference_id?: string }
  ) =>
    apiService.post<{ success: boolean }>(`/api/orders/${orderId}/payments`, {
      payment_method: payload.method,
      ...payload,
    }),

  getOrderPayments: (orderId: string) =>
    apiService.get<{ payments?: Array<{ id: string; amount: number; status: string }> }>(
      `/api/orders/${orderId}/payments`
    ),

  refundOrder: async (orderId: string, payload: { amount?: number; reason?: string }) => {
    const res = await apiService.get<{
      payments?: Array<{ id: string; amount: number; status: string }>;
    }>(`/api/orders/${orderId}/payments`);
    const payments = res.payments || [];
    const target =
      payments.find((p) => p.status === "completed" || p.status === "paid") || payments[0];
    if (!target) {
      throw new ApiError("No settled payment found on this order to refund", 400);
    }
    return apiService.post<{ success: boolean }>(
      `/api/orders/${orderId}/payments/${target.id}/refund`,
      {
        amount: payload.amount ?? target.amount,
        reason: payload.reason || "Mobile POS refund",
      }
    );
  },

  listHeldOrders: () => apiService.get<HeldOrder[]>(withBranchQuery("/api/held-orders")),

  createHeldOrder: (payload: Record<string, unknown>) =>
    apiService.post<{ success: boolean; held_order: HeldOrder }>("/api/held-orders", {
      branch_id: tokenProvider?.().branchId || undefined,
      ...payload,
    }),

  deleteHeldOrder: (id: string) =>
    apiService.delete<{ success: boolean }>(`/api/held-orders/${id}`),

  // Tables
  listTables: () => apiService.get<{ tables?: DiningTable[] } | DiningTable[]>(withBranchQuery("/api/tables")),

  createTable: (payload: { table_number: string; capacity: number; floor?: string; section?: string }) =>
    apiService.post<{ success: boolean; table: DiningTable }>("/api/tables", {
      branch_id: tokenProvider?.().branchId || undefined,
      ...payload,
    }),

  updateTable: (
    id: string,
    payload: { table_number?: string; capacity?: number; floor?: string; section?: string }
  ) => apiService.put<{ success: boolean }>(`/api/tables/${id}`, payload),

  deactivateTable: (id: string) =>
    apiService.post<{ success: boolean }>(`/api/tables/${id}/deactivate`, {}),

  updateTableStatus: (id: string, status: string) =>
    apiService.patch<{ success: boolean }>(`/api/tables/${id}/status`, { status }),

  // Kitchen Display System (Cloud uses /api/kitchen/tickets)
  listKitchenTickets: () =>
    apiService.get<{ tickets?: KitchenTicket[] } | KitchenTicket[]>(withBranchQuery("/api/kitchen/tickets")),

  updateKitchenTicketStatus: (id: string, status: string) =>
    apiService.patch<{ success: boolean }>(`/api/kitchen/tickets/${id}/status`, { status }),

  // Customers & CRM
  listCustomers: () => apiService.get<{ customers?: Customer[] } | Customer[]>("/api/customers"),

  lookupCustomerByPhone: (phone: string) =>
    apiService.get<{ customer: Customer | null }>(`/api/crm/lookup?phone=${encodeURIComponent(phone)}`),

  createCustomer: (payload: { name: string; phone: string; email?: string }) =>
    apiService.post<{ customer: Customer }>("/api/customers", payload),

  // Inventory & Reports
  listInventory: () =>
    apiService.get<{ ingredients?: InventoryIngredient[] } | InventoryIngredient[]>(
      withBranchQuery("/api/inventory/ingredients")
    ),
  createIngredient: (payload: {
    name: string;
    unit: string;
    current_stock: number;
    par_level: number;
    minimum_stock?: number;
    category?: string;
  }) =>
    apiService.post<{ ingredient?: InventoryIngredient; ok?: boolean }>("/api/inventory/ingredients", {
      branch_id: tokenProvider?.().branchId || undefined,
      ...payload,
    }),
  updateIngredient: (
    id: string,
    payload: {
      name?: string;
      unit?: string;
      current_stock?: number;
      par_level?: number;
      minimum_stock?: number;
      category?: string;
    }
  ) => apiService.put<{ ingredient?: InventoryIngredient; ok?: boolean }>(`/api/inventory/ingredients/${id}`, payload),
  deleteIngredient: (id: string) =>
    apiService.delete<{ ok?: boolean; success?: boolean }>(`/api/inventory/ingredients/${id}`),

  getReportsSummary: (startDate: string, endDate: string) =>
    apiService.get<DashboardSummary>(
      withBranchQuery("/api/reports", { start_date: startDate, end_date: endDate })
    ),

  // Staff & Cash Shifts / Closures
  listStaff: () => apiService.get<{ staff?: StaffUser[] }>("/api/staff"),
  getCurrentShift: () =>
    apiService.get<{ session: CashShiftSession | null }>(withBranchQuery("/api/cash-closures/sessions/current")),
  openShift: (openingCash: number) =>
    apiService.post<{ session: CashShiftSession }>("/api/cash-closures/sessions/open", {
      branch_id: tokenProvider?.().branchId || undefined,
      opening_cash: openingCash,
    }),
  listCashClosures: () =>
    apiService.get<{ closures?: CashClosureRecord[] }>(withBranchQuery("/api/cash-closures")),
  closeShift: (payload: { actual_cash: number; opening_cash?: number; notes?: string }) =>
    apiService.post<{ closure: CashClosureRecord }>("/api/cash-closures", {
      branch_id: tokenProvider?.().branchId || undefined,
      ...payload,
    }),
};
