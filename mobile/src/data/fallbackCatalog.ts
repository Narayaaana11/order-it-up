import type { Category, DiningTable, KitchenTicket, OrderRecord, Product } from "../types/pos";

export const FALLBACK_CATEGORIES: Category[] = [
  { id: "all", name: "All" },
  { id: "starters", name: "Starters" },
  { id: "mains", name: "Mains" },
  { id: "breads", name: "Breads" },
  { id: "beverages", name: "Beverages" },
];

export const FALLBACK_PRODUCTS: Product[] = [
  { id: "p1", name: "Paneer Tikka", sku: "STR-01", price: 280, category_id: "starters", category_name: "Starters", dietary_type: "veg", is_available: true, image_url: "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=400&q=80" },
  { id: "p2", name: "Butter Chicken", sku: "MAN-01", price: 360, category_id: "mains", category_name: "Mains", dietary_type: "non_veg", is_available: true, image_url: "https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=400&q=80" },
  { id: "p3", name: "Garlic Naan", sku: "BRD-01", price: 92.5, category_id: "breads", category_name: "Breads", dietary_type: "veg", is_available: true, image_url: "https://images.unsplash.com/photo-1626074353765-517a681e40be?w=400&q=80" },
  { id: "p4", name: "Dal Makhani", sku: "MAN-02", price: 295, category_id: "mains", category_name: "Mains", dietary_type: "veg", is_available: true, image_url: "https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=400&q=80" },
  { id: "p5", name: "Veg Dum Biryani", sku: "MAN-03", price: 310, category_id: "mains", category_name: "Mains", dietary_type: "veg", is_available: true, image_url: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=400&q=80" },
  { id: "p6", name: "Masala Chai", sku: "BEV-01", price: 60, category_id: "beverages", category_name: "Beverages", dietary_type: "veg", is_available: true, image_url: "https://images.unsplash.com/photo-1561336313-0bd5e0b27ec8?w=400&q=80" },
];

export const FALLBACK_TABLES: DiningTable[] = [
  { id: "t1", table_number: "T-01", floor_name: "Main Hall", capacity: 4, status: "available" },
  { id: "t2", table_number: "T-02", floor_name: "Main Hall", capacity: 4, status: "occupied", running_total: 1240, waiter_name: "Priya", occupied_since: new Date(Date.now() - 24 * 60000).toISOString() },
  { id: "t3", table_number: "T-03", floor_name: "Main Hall", capacity: 2, status: "billing", running_total: 680, waiter_name: "Aarav", occupied_since: new Date(Date.now() - 41 * 60000).toISOString() },
  { id: "t4", table_number: "T-04", floor_name: "AC Lounge", capacity: 6, status: "occupied", running_total: 887.25, waiter_name: "Aarav", occupied_since: new Date(Date.now() - 12 * 60000).toISOString() },
  { id: "t5", table_number: "T-05", floor_name: "AC Lounge", capacity: 4, status: "reserved" },
  { id: "t6", table_number: "T-06", floor_name: "Patio", capacity: 2, status: "available" },
];

export const FALLBACK_ORDERS: OrderRecord[] = [
  {
    id: "ord-1042",
    order_number: "ORD-1042",
    order_type: "dine_in",
    status: "paid",
    payment_method: "UPI",
    table_name: "T-04",
    subtotal: 845,
    tax_amount: 42.25,
    discount_amount: 0,
    grand_total: 887.25,
    items: [
      { product_name: "Paneer Tikka", quantity: 1, unit_price: 280 },
      { product_name: "Butter Chicken", quantity: 1, unit_price: 360 },
      { product_name: "Garlic Naan", quantity: 2, unit_price: 92.5 },
    ],
    created_at: new Date(Date.now() - 18 * 60000).toISOString(),
  },
];

export const FALLBACK_TICKETS: KitchenTicket[] = [
  {
    id: "kot-1",
    order_id: "ord-1042",
    order_number: "1042",
    table_name: "Table T-04",
    order_type: "dine_in",
    status: "pending",
    items: [
      { name: "Paneer Tikka", quantity: 2, notes: "LESS SPICY" },
      { name: "Butter Chicken", quantity: 1 },
      { name: "Garlic Naan", quantity: 3 },
    ],
    created_at: new Date(Date.now() - 12 * 60000).toISOString(),
  },
  {
    id: "kot-2",
    order_id: "ord-1043",
    order_number: "1043",
    table_name: "Takeaway",
    order_type: "takeaway",
    status: "preparing",
    items: [{ name: "Veg Dum Biryani", quantity: 1, notes: "JAIN - NO ONION/GARLIC" }],
    created_at: new Date(Date.now() - 19 * 60000).toISOString(),
  },
];
