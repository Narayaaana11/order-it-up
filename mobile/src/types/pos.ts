export type ConnectionMode = "cloud" | "lan";

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: string;
  organization_id: string;
  organization_name?: string;
  assigned_branch_id?: string | null;
}

export interface Branch {
  id: string;
  name: string;
  code?: string | null;
  is_main_branch?: boolean | number;
  status?: string;
}

export interface CashShiftSession {
  id: string;
  status: "open" | "closed" | string;
  opening_cash: number;
  opened_at: string;
  opened_by?: string;
}

export interface CashClosureRecord {
  id: string;
  z_number: number;
  business_date: string;
  opening_float: number;
  expected_cash: number;
  counted_cash: number;
  card_total: number;
  upi_total: number;
  gross_sales: number;
  closed_at: string;
  closed_by: string;
  variance: number;
}

export interface Category {
  id: string;
  name: string;
  sort_order?: number;
}

export interface AddonItem {
  id: string;
  name: string;
  price: number;
}

export interface AddonGroup {
  id: string;
  name: string;
  is_required?: boolean;
  min_selection?: number;
  max_selection?: number;
  allow_multiple_quantities?: boolean;
  addons: AddonItem[];
}

export interface Product {
  id: string;
  name: string;
  sku?: string | null;
  price: number;
  category_id?: string | null;
  category_name?: string | null;
  image_url?: string | null;
  image?: string | null;
  tax_rate?: number;
  dietary_type?: "veg" | "non_veg" | "egg" | null;
  tags?: string[] | null;
  is_available?: boolean;
  stock_quantity?: number | null;
  addon_groups?: AddonGroup[];
}

export interface SelectedModifier {
  id?: string;
  name: string;
  price: number;
  quantity: number;
}

export interface CartItem {
  lineId: string;
  product: Product;
  quantity: number;
  modifiers: SelectedModifier[];
  specialInstructions?: string;
}

export type OrderType = "dine_in" | "takeaway" | "delivery";

export interface DiningTable {
  id: string;
  table_number: string;
  floor_name?: string | null;
  floor?: string | null;
  section?: string | null;
  capacity: number;
  status: "available" | "occupied" | "billing" | "reserved" | string;
  active_order_id?: string | null;
  current_order_id?: string | null;
  running_total?: number | null;
  current_order_total?: number | null;
  waiter_name?: string | null;
  occupied_since?: string | null;
}

export interface OrderRecord {
  id: string;
  order_number?: string | null;
  order_type: OrderType | string;
  status: string;
  payment_status?: string;
  payment_method?: string | null;
  table_id?: string | null;
  table_name?: string | null;
  table_number?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  subtotal: number;
  tax_amount: number;
  tax_total?: number;
  discount_amount: number;
  discount_total?: number;
  grand_total: number;
  items?: Array<{
    id?: string;
    product_name?: string;
    name?: string;
    quantity: number;
    unit_price: number;
  }>;
  created_at: string;
}

export interface HeldOrder {
  id: string;
  table_id?: string | null;
  table_name?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  guest_count: number;
  order_notes?: string | null;
  items: Array<{
    product_id: string;
    product_name: string;
    quantity: number;
    unit_price: number;
    modifiers?: SelectedModifier[];
    special_instructions?: string;
  }>;
  created_at: string;
}

export interface KitchenTicket {
  id: string;
  order_id: string;
  order_number?: string | null;
  table_name?: string | null;
  table_number?: string | null;
  order_type?: string | null;
  status: "pending" | "waiting" | "preparing" | "ready" | "served" | "completed" | string;
  items: Array<{
    name?: string;
    product_name?: string;
    quantity: number;
    notes?: string | null;
    instructions?: string | null;
    modifiers?: unknown[];
  }>;
  created_at: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  visits_count?: number;
  total_spent?: number;
  wallet_balance?: number;
}

export interface InventoryIngredient {
  id: string;
  name: string;
  sku?: string | null;
  category?: string | null;
  unit: string;
  current_stock: number;
  par_level?: number;
  minimum_stock?: number;
  is_available?: boolean;
}

export interface DashboardSummary {
  grossCollected: number;
  netCollected: number;
  refunded: number;
  billCount: number;
  avgOrderValue: number;
  paymentMethods: Array<{ method: string; count: number; total: number }>;
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
}

export interface OutboxMutation {
  id: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body_json: string;
  created_at: string;
  attempts: number;
  last_error?: string | null;
}
