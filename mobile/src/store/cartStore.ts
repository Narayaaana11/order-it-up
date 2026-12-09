import { create } from "zustand";
import type {
  CartItem,
  Customer,
  DiningTable,
  HeldOrder,
  OrderType,
  Product,
  SelectedModifier,
} from "../types/pos";

interface CartState {
  items: CartItem[];
  orderType: OrderType;
  selectedTable: DiningTable | null;
  selectedCustomer: Customer | null;
  discountAmount: number;
  orderNotes: string;
  addItem: (product: Product, modifiers?: SelectedModifier[], specialInstructions?: string) => void;
  updateQuantity: (lineId: string, delta: number) => void;
  updateItemNotes: (lineId: string, specialInstructions: string) => void;
  removeItem: (lineId: string) => void;
  setOrderType: (type: OrderType) => void;
  setSelectedTable: (table: DiningTable | null) => void;
  setSelectedCustomer: (customer: Customer | null) => void;
  setDiscountAmount: (amount: number) => void;
  setOrderNotes: (notes: string) => void;
  loadHeldOrder: (held: HeldOrder) => void;
  clearCart: () => void;
}

function buildLineId(productId: string, modifiers: SelectedModifier[], note?: string) {
  const modKey = modifiers.map((m) => `${m.id || m.name}:${m.quantity}`).sort().join("|");
  return `${productId}__${modKey}__${(note || "").trim()}`;
}

export interface TaxConfig {
  gstEnabled?: boolean;
  cgstRate?: number;
  sgstRate?: number;
}

export function calculateCartTotals(
  items: CartItem[],
  discountAmount: number,
  taxConfig?: TaxConfig
) {
  const subtotal = items.reduce((sum, item) => {
    const modsTotal = item.modifiers.reduce((mSum, m) => mSum + m.price * m.quantity, 0);
    return sum + (item.product.price + modsTotal) * item.quantity;
  }, 0);
  const taxable = Math.max(0, subtotal - discountAmount);
  const gstEnabled = taxConfig?.gstEnabled ?? true;
  const cgstPct = gstEnabled ? (taxConfig?.cgstRate ?? 2.5) : 0;
  const sgstPct = gstEnabled ? (taxConfig?.sgstRate ?? 2.5) : 0;
  const cgst = Math.round(taxable * (cgstPct / 100) * 100) / 100;
  const sgst = Math.round(taxable * (sgstPct / 100) * 100) / 100;
  const grandTotal = Math.round((taxable + cgst + sgst) * 100) / 100;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  return { subtotal, cgst, sgst, taxTotal: cgst + sgst, grandTotal, itemCount };
}

export const useCartStore = create<CartState>((set) => ({
  items: [],
  orderType: "dine_in",
  selectedTable: null,
  selectedCustomer: null,
  discountAmount: 0,
  orderNotes: "",

  addItem: (product, modifiers = [], specialInstructions) =>
    set((state) => {
      const lineId = buildLineId(product.id, modifiers, specialInstructions);
      const existing = state.items.find((i) => i.lineId === lineId);
      if (existing) {
        return {
          items: state.items.map((i) =>
            i.lineId === lineId ? { ...i, quantity: i.quantity + 1 } : i
          ),
        };
      }
      return {
        items: [
          ...state.items,
          { lineId, product, quantity: 1, modifiers, specialInstructions },
        ],
      };
    }),

  updateQuantity: (lineId, delta) =>
    set((state) => ({
      items: state.items
        .map((i) => (i.lineId === lineId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0),
    })),

  updateItemNotes: (lineId, specialInstructions) =>
    set((state) => ({
      items: state.items.map((i) =>
        i.lineId === lineId
          ? { ...i, specialInstructions: specialInstructions.trim() || undefined }
          : i
      ),
    })),

  removeItem: (lineId) =>
    set((state) => ({
      items: state.items.filter((i) => i.lineId !== lineId),
    })),

  setOrderType: (orderType) => set({ orderType }),
  setSelectedTable: (selectedTable) => set({ selectedTable }),
  setSelectedCustomer: (selectedCustomer) => set({ selectedCustomer }),
  setDiscountAmount: (discountAmount) => set({ discountAmount: Math.max(0, discountAmount) }),
  setOrderNotes: (orderNotes) => set({ orderNotes }),

  loadHeldOrder: (held) =>
    set({
      orderType: held.table_id ? "dine_in" : "takeaway",
      selectedTable: held.table_id
        ? {
            id: held.table_id,
            table_number: held.table_name || "Table",
            capacity: held.guest_count || 2,
            status: "occupied",
          }
        : null,
      selectedCustomer: held.customer_name
        ? {
            id: held.customer_id || "cust-held",
            name: held.customer_name,
            phone: held.customer_phone || "",
          }
        : null,
      orderNotes: held.order_notes || "",
      items: (held.items || []).map((item, idx) => ({
        lineId: `${item.product_id}_${idx}`,
        product: {
          id: item.product_id,
          name: item.product_name,
          price: item.unit_price,
        },
        quantity: item.quantity,
        modifiers: item.modifiers || [],
        specialInstructions: item.special_instructions,
      })),
    }),

  clearCart: () =>
    set({
      items: [],
      selectedTable: null,
      selectedCustomer: null,
      discountAmount: 0,
      orderNotes: "",
    }),
}));
