/**
 * Canonical Feature Catalog, Modular Entitlements & Quote Calculator
 *
 * Shared across Cloud API (D1/Worker), Desktop Express backend (main/),
 * Desktop/Tablet UI (desktop-ui/), and Landing/Platform Admin (landing/).
 *
 * Core POS (always included, even on mini/free-UPI setups):
 * - Order taking, billing, held orders, refunds, cash closures
 * - Menu & category management, staff PINs, basic daily reports
 * - Thermal receipt/KOT printing
 * - Free Bill UPI QR (static/VPA QR shown on screen with manual cashier verify)
 */

export type FeatureKey =
  | 'multiTerminal'
  | 'multiOutlet'
  | 'kdsStations'
  | 'waiterApp'
  | 'qrOrdering'
  | 'customerDisplay'
  | 'merchantUpi'
  | 'aiCopilot'
  | 'whatsappReceipts'
  | 'onlineAggregators'
  | 'deliveryDispatch'
  | 'tablesReservations'
  | 'inventoryTracking'
  | 'advancedReports'
  | 'loyaltyGiftCards'
  | 'cloudSync';

export interface PlanEntitlements {
  maxTerminals: number;
  multiTerminal: boolean;
  multiOutlet: boolean;
  kdsStations: boolean;
  waiterApp: boolean;
  qrOrdering: boolean;
  customerDisplay: boolean;
  merchantUpi: boolean;
  aiCopilot: boolean;
  whatsappReceipts: boolean;
  onlineAggregators: boolean;
  deliveryDispatch: boolean;
  tablesReservations: boolean;
  inventoryTracking: boolean;
  advancedReports: boolean;
  loyaltyGiftCards: boolean;
  cloudSync: boolean;
}

export type FeatureCategory =
  | 'scale'
  | 'kitchen_floor'
  | 'payments'
  | 'growth'
  | 'intelligence'
  | 'operations';

export interface FeatureCatalogItem {
  key: FeatureKey;
  name: string;
  description: string;
  category: FeatureCategory;
  monthlyPriceMinor: number; // INR paise (e.g. 29900 = ₹299/mo)
}

export const BASE_POS_MONTHLY_MINOR = 49900; // ₹499/mo Core POS + 1 terminal + Free Bill UPI QR
export const EXTRA_TERMINAL_MONTHLY_MINOR = 19900; // ₹199/mo per extra terminal
export const ANNUAL_BILLING_MONTHS = 10; // Pay 10 months, get 12 months (2 months free)

export const CORE_POS_INCLUDED_ITEMS: readonly string[] = [
  '1 POS Terminal License',
  'Core Billing, Orders, Held Orders & Refunds',
  'Free Bill UPI QR (Static/VPA QR with Manual Cashier Verify)',
  'Menu, Categories & Add-on Modifiers',
  'Staff PINs, Shifts & Cash Closures',
  'Thermal Receipt & KOT Printing',
  'Basic Daily Sales Summary',
];

export const FEATURE_CATALOG: readonly FeatureCatalogItem[] = [
  {
    key: 'multiTerminal',
    name: 'Multi-Terminal POS',
    description: 'Connect multiple billing counters to the same restaurant database.',
    category: 'scale',
    monthlyPriceMinor: 19900,
  },
  {
    key: 'multiOutlet',
    name: 'Multi-Outlet HQ',
    description: 'Centralized HQ dashboard, branch hierarchy, and inter-branch stock transfers.',
    category: 'scale',
    monthlyPriceMinor: 99900,
  },
  {
    key: 'kdsStations',
    name: 'Kitchen Display System (KDS)',
    description: 'Real-time standalone KDS (:3002), station routing, and prep timers.',
    category: 'kitchen_floor',
    monthlyPriceMinor: 29900,
  },
  {
    key: 'waiterApp',
    name: 'Waiter / Server App',
    description: 'Mobile & tablet waiter station (:3003 / /tablet-waiter) for tableside ordering.',
    category: 'kitchen_floor',
    monthlyPriceMinor: 19900,
  },
  {
    key: 'tablesReservations',
    name: 'Tables & Reservations',
    description: 'Interactive floorplan, table status tracking, and guest reservations.',
    category: 'kitchen_floor',
    monthlyPriceMinor: 19900,
  },
  {
    key: 'qrOrdering',
    name: 'Customer QR Ordering',
    description: 'Self-service table QR menu and live order submission to POS.',
    category: 'growth',
    monthlyPriceMinor: 29900,
  },
  {
    key: 'customerDisplay',
    name: 'Customer-Facing Display',
    description: 'Secondary screen showing live cart items, totals, and payment QR.',
    category: 'kitchen_floor',
    monthlyPriceMinor: 9900,
  },
  {
    key: 'merchantUpi',
    name: 'Merchant / Gateway UPI & Card',
    description: 'Automated Razorpay/gateway UPI & card verification, webhooks, and soundbox sync.',
    category: 'payments',
    monthlyPriceMinor: 29900,
  },
  {
    key: 'aiCopilot',
    name: 'AI Copilot & Insights',
    description: 'Natural-language AI assistant for sales insights, forecasting, and ops (capped queries/mo).',
    category: 'intelligence',
    monthlyPriceMinor: 49900,
  },
  {
    key: 'whatsappReceipts',
    name: 'WhatsApp Receipts & Bot',
    description: 'Send digital bills via WhatsApp (includes 500 utility msgs/mo on add-on, 1,000 on Pro, 2,000 on Enterprise).',
    category: 'growth',
    monthlyPriceMinor: 29900,
  },
  {
    key: 'onlineAggregators',
    name: 'Online Aggregators (Swiggy / Zomato)',
    description: 'Ingest and manage third-party delivery aggregator orders inside POS.',
    category: 'growth',
    monthlyPriceMinor: 59900,
  },
  {
    key: 'deliveryDispatch',
    name: 'In-House Delivery Dispatch',
    description: 'Assign riders, track delivery handoffs, and reconcile COD collections.',
    category: 'operations',
    monthlyPriceMinor: 19900,
  },
  {
    key: 'inventoryTracking',
    name: 'Inventory, Recipes & Vendors',
    description: 'Ingredient stock ledger, recipe COGS, purchase orders, and vendor management.',
    category: 'operations',
    monthlyPriceMinor: 39900,
  },
  {
    key: 'advancedReports',
    name: 'Advanced Reports, Expenses & Tax',
    description: 'Detailed analytics, expense tracking, GST/tax packs, e-invoicing, and SAF-T.',
    category: 'intelligence',
    monthlyPriceMinor: 39900,
  },
  {
    key: 'loyaltyGiftCards',
    name: 'Loyalty, Gift Cards & House Accounts',
    description: 'Customer wallet, loyalty points, gift cards, and corporate house accounts.',
    category: 'growth',
    monthlyPriceMinor: 29900,
  },
  {
    key: 'cloudSync',
    name: 'Cloud Sync & Automated Backups',
    description: 'Real-time Cloud D1 sync plus automated S3 / Google Drive / MongoDB backups.',
    category: 'operations',
    monthlyPriceMinor: 24900,
  },
] as const;

export const ALL_FEATURE_KEYS: readonly FeatureKey[] = FEATURE_CATALOG.map((f) => f.key);

export const CORE_ONLY_ENTITLEMENTS: PlanEntitlements = {
  maxTerminals: 1,
  multiTerminal: false,
  multiOutlet: false,
  kdsStations: false,
  waiterApp: false,
  qrOrdering: false,
  customerDisplay: false,
  merchantUpi: false,
  aiCopilot: false,
  whatsappReceipts: false,
  onlineAggregators: false,
  deliveryDispatch: false,
  tablesReservations: false,
  inventoryTracking: false,
  advancedReports: false,
  loyaltyGiftCards: false,
  cloudSync: false,
};

export const FULL_ENTITLEMENTS: PlanEntitlements = {
  maxTerminals: 9999,
  multiTerminal: true,
  multiOutlet: true,
  kdsStations: true,
  waiterApp: true,
  qrOrdering: true,
  customerDisplay: true,
  merchantUpi: true,
  aiCopilot: true,
  whatsappReceipts: true,
  onlineAggregators: true,
  deliveryDispatch: true,
  tablesReservations: true,
  inventoryTracking: true,
  advancedReports: true,
  loyaltyGiftCards: true,
  cloudSync: true,
};

export const LEGACY_PLAN_ENTITLEMENTS: Record<'starter' | 'pro' | 'enterprise', PlanEntitlements> = {
  starter: { ...CORE_ONLY_ENTITLEMENTS },
  pro: {
    ...CORE_ONLY_ENTITLEMENTS,
    maxTerminals: 3,
    multiTerminal: true,
    kdsStations: true,
    waiterApp: true,
    qrOrdering: true,
    customerDisplay: true,
    tablesReservations: true,
    cloudSync: true,
    whatsappReceipts: true,
    advancedReports: true,
    inventoryTracking: true,
  },
  enterprise: { ...FULL_ENTITLEMENTS },
};

export type PlanCode = 'starter' | 'pro' | 'enterprise';

export interface CanonicalPlanDefinition {
  id: PlanCode;
  name: string;
  badge: string;
  description: string;
  monthlyMinor: number;
  yearlyMinor: number;
  monthly: number;
  yearly: number;
  popular: boolean;
  ctaText: string;
}

export const CANONICAL_PLAN_PRICING: Record<PlanCode, CanonicalPlanDefinition> = {
  starter: {
    id: 'starter',
    name: 'Starter Plan',
    badge: 'Solo Counters & Cafes',
    description: 'Essential offline billing, core dashboard, Free Bill UPI QR, and thermal printing for single-counter cafes, quick-service stalls, and food trucks.',
    monthlyMinor: 49900,
    yearlyMinor: 499000,
    monthly: 499,
    yearly: 4990,
    popular: false,
    ctaText: 'Get Started',
  },
  pro: {
    id: 'pro',
    name: 'Professional Plan',
    badge: 'Most Popular • Dine-in & QSR',
    description: 'Full-scale restaurant operations with KDS, Waiter App, table QR ordering, customer display, inventory, and WhatsApp receipts (1,000 utility msgs/mo).',
    monthlyMinor: 149900,
    yearlyMinor: 1499000,
    monthly: 1499,
    yearly: 14990,
    popular: true,
    ctaText: 'Start 14-Day Free Trial',
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise Plan',
    badge: 'Chains & Multi-Outlet Brands',
    description: 'Unlimited terminals, multi-outlet HQ, Swiggy/Zomato aggregators, AI Copilot, loyalty, merchant gateway UPI, and WhatsApp (2,000 utility msgs/mo).',
    monthlyMinor: 349900,
    yearlyMinor: 3499000,
    monthly: 3499,
    yearly: 34990,
    popular: false,
    ctaText: 'Contact Enterprise Sales',
  },
};

export function isValidFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && ALL_FEATURE_KEYS.includes(value as FeatureKey);
}

/**
 * Normalizes a partial or legacy entitlements object into the full 16-flag PlanEntitlements.
 */
export function normalizeEntitlements(
  raw: unknown,
  fallbackPlan: 'starter' | 'pro' | 'enterprise' = 'starter',
): PlanEntitlements {
  const base = LEGACY_PLAN_ENTITLEMENTS[fallbackPlan] || CORE_ONLY_ENTITLEMENTS;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...base };
  }
  const obj = raw as Record<string, unknown>;
  const parsedTerminals = Number(obj.maxTerminals);
  const maxTerminals = Number.isFinite(parsedTerminals) && parsedTerminals >= 1
    ? Math.floor(parsedTerminals)
    : base.maxTerminals;

  const result: PlanEntitlements = {
    ...base,
    maxTerminals,
  };

  for (const key of ALL_FEATURE_KEYS) {
    if (typeof obj[key] === 'boolean') {
      result[key] = obj[key] as boolean;
    }
  }

  // Keep maxTerminals and multiTerminal consistent if explicitly multi-terminal
  if (result.multiTerminal && result.maxTerminals < 2) {
    result.maxTerminals = 2;
  }

  return result;
}

export interface QuoteLineItem {
  code: string;
  label: string;
  monthlyMinor: number;
}

export interface FeatureQuote {
  billingCycle: 'monthly' | 'yearly';
  baseMonthlyMinor: number;
  addonsMonthlyMinor: number;
  extraTerminalsCount: number;
  extraTerminalsMonthlyMinor: number;
  computedMonthlyMinor: number;
  computedAnnualMinor: number;
  annualSavingsMinor: number;
  effectiveAmountMinor: number;
  isCustomOverride: boolean;
  lineItems: QuoteLineItem[];
}

export function calculateFeatureQuote(params: {
  entitlements: PlanEntitlements;
  billingCycle: 'monthly' | 'yearly';
  customAmountMinor?: number | null;
}): FeatureQuote {
  const { entitlements, billingCycle, customAmountMinor } = params;
  const lineItems: QuoteLineItem[] = [
    {
      code: 'core_pos',
      label: 'Core POS + 1 Terminal + Free Bill UPI QR',
      monthlyMinor: BASE_POS_MONTHLY_MINOR,
    },
  ];

  let addonsMonthlyMinor = 0;
  for (const item of FEATURE_CATALOG) {
    if (entitlements[item.key]) {
      addonsMonthlyMinor += item.monthlyPriceMinor;
      lineItems.push({
        code: item.key,
        label: item.name,
        monthlyMinor: item.monthlyPriceMinor,
      });
    }
  }

  const extraTerminalsCount = Math.max(0, Math.floor(entitlements.maxTerminals || 1) - 1);
  const extraTerminalsMonthlyMinor = extraTerminalsCount * EXTRA_TERMINAL_MONTHLY_MINOR;
  if (extraTerminalsCount > 0) {
    lineItems.push({
      code: 'extra_terminals',
      label: `Extra POS Terminals (${extraTerminalsCount} × ₹${EXTRA_TERMINAL_MONTHLY_MINOR / 100})`,
      monthlyMinor: extraTerminalsMonthlyMinor,
    });
  }

  const computedMonthlyMinor = BASE_POS_MONTHLY_MINOR + addonsMonthlyMinor + extraTerminalsMonthlyMinor;
  const computedAnnualMinor = computedMonthlyMinor * ANNUAL_BILLING_MONTHS;
  const annualSavingsMinor = computedMonthlyMinor * (12 - ANNUAL_BILLING_MONTHS);

  const hasCustomOverride =
    typeof customAmountMinor === 'number' &&
    Number.isFinite(customAmountMinor) &&
    customAmountMinor >= 0;

  const effectiveAmountMinor = hasCustomOverride
    ? Math.round(customAmountMinor)
    : billingCycle === 'yearly'
      ? computedAnnualMinor
      : computedMonthlyMinor;

  return {
    billingCycle,
    baseMonthlyMinor: BASE_POS_MONTHLY_MINOR,
    addonsMonthlyMinor,
    extraTerminalsCount,
    extraTerminalsMonthlyMinor,
    computedMonthlyMinor,
    computedAnnualMinor,
    annualSavingsMinor,
    effectiveAmountMinor,
    isCustomOverride: hasCustomOverride,
    lineItems,
  };
}
