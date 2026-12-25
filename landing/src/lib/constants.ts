import { CANONICAL_PLAN_PRICING } from "./feature-catalog";

export const BRAND = {
  name: "Order It Up",
  tagline: "Offline-first restaurant operations, currently in pilot testing",
  eyebrow: "EARLY-ACCESS PILOT • OFFLINE-FIRST DESIGN • LOCAL WORKFLOWS",
  description:
    "An early-stage restaurant operations product exploring local-first billing, kitchen display workflows and compatible hardware integrations with pilot users.",
  company: "Order It Up pilot team",
  version: "v1.0.0-desktop",
};

export const UNSPLASH_ASSETS = {
  posTerminalCounter:
    "https://images.unsplash.com/photo-1556740738-b6a63e27c4df?auto=format&fit=crop&w=1200&q=80",
  posCashierRegister:
    "https://images.unsplash.com/photo-1556742049-0a67c5574f73?auto=format&fit=crop&w=1200&q=80",
  kitchenChefPrep:
    "https://images.unsplash.com/photo-1577219491135-ce391730fb2c?auto=format&fit=crop&w=1200&q=80",
  kitchenBrigadeLine:
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=1200&q=80",
  restaurantFloorTables:
    "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80",
  restaurantAtmosphere:
    "https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=1200&q=80",
  waiterMobileTablet:
    "https://images.unsplash.com/photo-1556740758-90de374c12ad?auto=format&fit=crop&w=1200&q=80",
  accountingLedger:
    "https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=1200&q=80",
  dishes: {
    trufflePizza:
      "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=160&q=80",
    paneerTikka:
      "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=160&q=80",
    coldBrewLatte:
      "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=160&q=80",
    chocolateLavaCake:
      "https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=160&q=80",
  },
};

export const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "Pricing & Plans", href: "#pricing" },
  { label: "Interactive Demo", href: "#ui-preview" },
  { label: "Role Personas", href: "#roles" },
  { label: "Hardware & Specs", href: "#specs" },
  { label: "FAQ", href: "#faq" },
];

export const PRICING_PLANS = [
  {
    id: CANONICAL_PLAN_PRICING.starter.id,
    name: "Starter",
    badge: CANONICAL_PLAN_PRICING.starter.badge,
    monthlyPrice: CANONICAL_PLAN_PRICING.starter.monthly,
    yearlyPrice: CANONICAL_PLAN_PRICING.starter.yearly,
    description: CANONICAL_PLAN_PRICING.starter.description,
    popular: CANONICAL_PLAN_PRICING.starter.popular,
    features: [
      { text: "1 POS Terminal license", included: true },
      { text: "Core counter billing & Free Bill UPI QR", included: true },
      { text: "Direct ESC/POS thermal printing (58/80mm)", included: true },
      { text: "Daily cash register & shift closures", included: true },
      { text: "Local SQLite offline data storage", included: true },
      { text: "Kitchen Display System (KDS) & Waiter App", included: false },
      { text: "Customer QR ordering & WhatsApp receipts", included: false },
      { text: "Cloud sync & multi-branch HQ", included: false },
    ],
    ctaText: CANONICAL_PLAN_PRICING.starter.ctaText,
  },
  {
    id: CANONICAL_PLAN_PRICING.pro.id,
    name: "Professional",
    badge: CANONICAL_PLAN_PRICING.pro.badge,
    monthlyPrice: CANONICAL_PLAN_PRICING.pro.monthly,
    yearlyPrice: CANONICAL_PLAN_PRICING.pro.yearly,
    description: CANONICAL_PLAN_PRICING.pro.description,
    popular: CANONICAL_PLAN_PRICING.pro.popular,
    features: [
      { text: "Up to 3 POS & Waiter terminals", included: true },
      { text: "Kitchen Display System (KDS) & KOT routing", included: true },
      { text: "Customer QR Ordering & Customer-Facing Display", included: true },
      { text: "Cloud HQ sync & configured backups", included: true },
      { text: "WhatsApp itemized digital receipts", included: true },
      { text: "Ingredient inventory & recipe costing", included: true },
      { text: "Table floorplan, reservations & advanced GST reports", included: true },
      { text: "Multi-outlet HQ, AI Copilot & Swiggy/Zomato", included: false },
    ],
    ctaText: CANONICAL_PLAN_PRICING.pro.ctaText,
  },
  {
    id: CANONICAL_PLAN_PRICING.enterprise.id,
    name: "Enterprise",
    badge: CANONICAL_PLAN_PRICING.enterprise.badge,
    monthlyPrice: CANONICAL_PLAN_PRICING.enterprise.monthly,
    yearlyPrice: CANONICAL_PLAN_PRICING.enterprise.yearly,
    description: CANONICAL_PLAN_PRICING.enterprise.description,
    popular: CANONICAL_PLAN_PRICING.enterprise.popular,
    features: [
      { text: "Unlimited terminals across outlets", included: true },
      { text: "Multi-outlet central catalog & inter-branch transfers", included: true },
      { text: "Zomato / Swiggy online aggregator sync", included: true },
      { text: "AI Copilot & natural-language sales insights", included: true },
      { text: "Merchant / Gateway UPI & Loyalty Gift Cards", included: true },
      { text: "In-house delivery dispatch & rider COD tracking", included: true },
      { text: "Offline licensing option (release availability to be confirmed)", included: true },
      { text: "Priority support (scope confirmed in the pilot agreement)", included: true },
    ],
    ctaText: CANONICAL_PLAN_PRICING.enterprise.ctaText,
  },
];

export const TRUST_METRICS = [
  {
    value: "Local-first",
    label: "Desktop & Android POS",
    subtext: "Supported builds use a local SQLite data layer for eligible counter workflows; exact offline scope varies by build.",
  },
  {
    value: "Local network",
    label: "KDS & waiter workflows",
    subtext: "Kitchen and waiter devices use the restaurant LAN where the local service topology is enabled.",
  },
  {
    value: "Optional Cloud",
    label: "HQ, sync & backups",
    subtext: "Connected features require internet access, account authorization and deployment configuration.",
  },
  {
    value: "16 Modules",
    label: "Pilot add-on catalogue",
    subtext: "Entitlements and availability are confirmed for each pilot build and account; catalogue listing is not an availability guarantee.",
  },
];

export const CORE_FEATURES = [
  {
    id: "pos-billing",
    badge: "Core POS • Free UPI QR",
    title: "Fast Counter Billing & Free Bill UPI QR",
    description:
      "Engineered for high-volume counter queues. Barcode scanner support, fractional weighing scales, held orders, refunds, and built-in Free Bill static/VPA UPI QR with manual cashier verify.",
    icon: "ShoppingCart",
    highlights: ["Speed cart search & barcode scan", "Free Bill static UPI QR included", "Hold, recall & split-bill tenders"],
  },
  {
    id: "thermal-printing",
    badge: "ESC/POS Raw Driver",
    title: "Thermal Receipts & 24V Drawer Kick",
    description:
      "Native direct thermal printing without browser print dialog lag. Supports 58mm and 80mm rolls over USB, Ethernet LAN, Bluetooth, and Windows Spooler, with automated 24V cash drawer pulses.",
    icon: "Printer",
    highlights: ["Raw ESC/POS bytecode engine", "Automated 24V cash drawer pulse", "Custom merchant receipt templates"],
  },
  {
    id: "kds-kitchen",
    badge: "Local Network KDS & Waiter",
    title: "Real-Time KDS & Waiter App",
    description:
      "Kitchen Display System and mobile/tablet Waiter workflows with station routing, course firing and SLA timers. Supported local-service deployments use the restaurant LAN; optional remote synchronisation requires Cloud configuration.",
    icon: "ChefHat",
    highlights: ["Local ticket workflow where LAN service is enabled", "Bar, Grill, Fryer & Main stations", "SLA elapsed countdown alerts"],
  },
  {
    id: "floor-qr",
    badge: "Dine-In & Self-Service",
    title: "Floorplan, Reservations & Table QR",
    description:
      "Visual room designer for Indoor, Patio, and Rooftop seating with live dining timers, guest reservations, Customer-Facing Display, and self-service Customer QR Ordering.",
    icon: "QrCode",
    highlights: ["Interactive multi-floor canvas", "Table QR menu & live POS import", "Secondary customer display screen"],
  },
  {
    id: "modifiers-inventory",
    badge: "Catalog & Recipe COGS",
    title: "Modifiers, Recipes & Stock Control",
    description:
      "Hierarchical categories, multi-quantity add-on groups, dietary tags (Veg, Vegan, Egg, Gluten-Free), purchase orders, vendor ledgers, and automatic 86'd out-of-stock locking.",
    icon: "Sliders",
    highlights: ["Ingredient stock & recipe COGS", "Purchase orders & vendor ledger", "Automatic low-stock lockout"],
  },
  {
    id: "security-audit",
    badge: "15+ Country Tax Packs",
    title: "Multi-Role Security, Tax & Exports",
    description:
      "Six operational personas with Master Manager PIN gates, shift cash closures, configurable India GST & 14+ international tax packs, Tally XML, and SAF-T exports.",
    icon: "ShieldCheck",
    highlights: ["Master Manager PIN & audit log", "15+ regional tax pack configs", "Z-Report, Tally XML & SAF-T"],
  },
  {
    id: "whatsapp-loyalty",
    badge: "Guest Retention",
    title: "WhatsApp Receipts, Loyalty & Gift Cards",
    description:
      "Send itemized digital bills via WhatsApp, run customer loyalty points and wallets, issue gift cards, and manage corporate house accounts.",
    icon: "MessageSquare",
    highlights: ["WhatsApp itemized bill delivery", "Loyalty points & customer wallet", "Gift cards & house accounts"],
  },
  {
    id: "aggregators-delivery",
    badge: "Online & In-House",
    title: "Swiggy / Zomato & Delivery Dispatch",
    description:
      "Ingest and manage third-party aggregator orders inside POS alongside in-house rider dispatch, pickup verification, and COD collection reconciliation.",
    icon: "Bike",
    highlights: ["Swiggy & Zomato order ingestion", "In-house rider dispatch tracking", "COD settlement & phone masking"],
  },
  {
    id: "ai-cloud-backups",
    badge: "AI & Optional Cloud",
    title: "AI Copilot & Automated Backups",
    description:
      "AI insights, optional Cloud HQ synchronisation and configured backup destinations are capability-catalogue items. Provider availability depends on enabled modules, deployment configuration and the current pilot build.",
    icon: "Sparkles",
    highlights: ["AI insights where enabled", "Optional Cloud HQ synchronisation", "Backups to configured destinations where enabled"],
  },
];

export const ARCHITECTURE_LAYERS = [
  {
    level: "Desktop POS Local Data Layer",
    port: "Local SQLite WAL (oiu.db)",
    tech: "Electron desktop application + SQLite",
    description: "Supported desktop builds use local SQLite for eligible counter workflows. Cloud synchronization after reconnection depends on the deployed build and configuration.",
    status: "Local-first • build-dependent",
  },
  {
    level: "Android POS Local Data Layer",
    port: "Android SQLite + sync outbox",
    tech: "Capacitor Android POS",
    description: "Supported Android builds use local SQLite and an outbox for eligible offline workflows. Cloud synchronization requires connectivity and correct account configuration.",
    status: "Local-first • build-dependent",
  },
  {
    level: "Local Network & Peripherals",
    port: "LAN • KDS :3002 • Waiter :3003 • ESC/POS",
    tech: "Local service endpoints + compatible printers",
    description: "KDS and waiter workflows communicate over the restaurant LAN where that deployment is enabled. Printer and cash-drawer support depends on exact model, interface and setup.",
    status: "Configuration & hardware dependent",
  },
  {
    level: "Optional Cloud Services",
    port: "HTTPS / WSS (Internet required)",
    tech: "Cloudflare Workers + D1 + configured storage providers",
    description: "Optional connected services support account authentication, Cloud HQ, remote synchronization and configured off-site backups. Internet access and valid authorization are required.",
    status: "Optional • configuration-dependent",
  },
];

export const ROLE_PERSONAS = [
  {
    id: "cashier",
    title: "Front Cashier",
    subtitle: "High-Velocity Counter Operations",
    badge: "Checkout workflow demo",
    icon: "CreditCard",
    responsibilities: [
      "Lightning-fast barcode scanning and product search",
      "Dynamic split billing (Cash, Cards, UPI QR, Split Tenders)",
      "Instant 80mm thermal receipt printing & 24V drawer kick",
      "Shift opening float management and daily cash reconciliation",
    ],
    accent: "orange",
  },
  {
    id: "waiter",
    title: "Floor Captain & Waiter",
    subtitle: "Tableside Handheld Ordering",
    badge: "Mobile Handheld App",
    icon: "Smartphone",
    responsibilities: [
      "Real-time table status monitoring (Available, Occupied, Billed)",
      "Tableside order taking and course firing from mobile phones",
      "Item modifier selection (Spice level, cooking temperature, allergies)",
      "PIN-based device pairing where enabled by the pilot build",
    ],
    accent: "amber",
  },
  {
    id: "chef",
    title: "Kitchen Station Chef",
    subtitle: "Zero-Lag Order Preparation",
    badge: "Kitchen Display Workflow",
    icon: "ChefHat",
    responsibilities: [
      "Touch-friendly KDS view for kitchen ticket handling",
      "One-tap ticket bumping from Pending to Preparing to Ready",
      "Color-coded SLA alert timers (<8m green, 8-15m amber, >15m red)",
      "Station routing: Bar, Oven, Grill, Fryer, Main Kitchen",
    ],
    accent: "emerald",
  },
  {
    id: "manager",
    title: "Restaurant Owner & GM",
    subtitle: "Complete Operational Control",
    badge: "Executive HQ",
    icon: "Store",
    responsibilities: [
      "Master Manager PIN overrides for cancellations and refunds",
      "Live sales metrics, average order value (AOV), and table turnover",
      "Menu engineering matrix: Stars, Plowhorses, Puzzles, and Dogs",
      "Staff audit logs tracking every discount, void, and tender change",
    ],
    accent: "sky",
  },
  {
    id: "accountant",
    title: "Head Accountant",
    subtitle: "Financial & Reporting Workflows",
    badge: "Reports & exports",
    icon: "FileSpreadsheet",
    responsibilities: [
      "Review configured tax summaries and transaction records",
      "Daily Z-report cash closures with expected vs counted balances",
      "One-click Tally XML export for external accounting systems",
      "Export available reports for review with your accountant",
    ],
    accent: "purple",
  },
  {
    id: "driver",
    title: "Delivery Driver",
    subtitle: "Out-of-Store Fulfillment",
    badge: "Dispatch Ready",
    icon: "Bike",
    responsibilities: [
      "Order package pickup verification and customer address slips",
      "Live order dispatch timestamp tracking",
      "Cash-on-delivery (COD) collection tally",
      "Customer phone number masking for privacy protection",
    ],
    accent: "rose",
  },
];

export const MOCK_ORDER = {
  restaurant: "SAMPLE RESTAURANT — FICTIONAL",
  address: "Sample address, India — not a real business",
  gstin: "SAMPLE ONLY — NOT A VALID GSTIN",
  fssai: "SAMPLE ONLY — NOT A VALID FSSAI LICENCE",
  table: "DEMO TABLE 04",
  pax: 4,
  orderNo: "DEMO-001",
  cashier: "Demo Cashier",
  date: "SAMPLE DATE / TIME",
  items: [
    {
      id: "item-1",
      name: "Truffle Mushroom Wood-Fired Pizza",
      qty: 1,
      price: 540,
      modifier: "Extra Mozzarella (+₹60.00)",
      modPrice: 60,
      note: "Crispy thin crust, well done",
      tag: "veg",
    },
    {
      id: "item-2",
      name: "Artisanal Paneer Tikka Platter",
      qty: 2,
      price: 380,
      modifier: "Mint Chutney & Laccha Onion",
      modPrice: 0,
      note: "Chef special spice blend",
      tag: "veg",
    },
    {
      id: "item-3",
      name: "Classic Cold Brew Latte",
      qty: 2,
      price: 220,
      modifier: "Oat Milk Sub (x2) (+₹80.00)",
      modPrice: 80,
      note: "Served chilled with coffee ice cubes",
      tag: "vegan",
    },
    {
      id: "item-4",
      name: "Belgian Dark Chocolate Lava Cake",
      qty: 1,
      price: 280,
      modifier: "Vanilla Bean Gelato Scoop (+₹50.00)",
      modPrice: 50,
      note: "Hold for dessert call",
      tag: "egg",
    },
  ],
};

export const HARDWARE_SPECS = [
  {
    category: "Thermal Printers",
    supported: "Selected ESC/POS 80mm & 58mm models (testing required)",
    connectivity: "USB 2.0 / 3.0, Ethernet RJ45 TCP/IP, Bluetooth 4.0+, Windows Spooler",
    brands: "Epson TM-T82/TM-T88, Star Micronics, TVS RP-3150, Rongta, Munbyn, Bixolon, Xprinter",
  },
  {
    category: "Cash Drawers",
    supported: "Selected compatible cash drawers (electrical checks required)",
    connectivity: "Direct printer kick connection via DK port",
    behavior: "Auto-eject on Cash settlement, manual key lock audit",
  },
  {
    category: "Barcode & Scanners",
    supported: "1D / 2D Barcode & QR Code Scanners",
    connectivity: "USB HID Keyboard Emulation & Serial RS232",
    standards: "EAN-13, UPC-A, Code-128, QR Code, GS1 DataBar",
  },
  {
    category: "Weighing Scales",
    supported: "Digital Counter Scales (Price Computing)",
    connectivity: "Serial COM port RS-232 / USB Virtual COM",
    units: "Grams, Kilograms, Pounds, Ounces with tare support",
  },
  {
    category: "Operating Systems",
    supported: "Windows, macOS and Linux Desktop + Android POS (supported builds)",
    connectivity: "Local SQLite for supported POS workflows; optional Cloud services require internet connectivity",
    runtime: "Bundled Electron 45 + SQLite WAL on Desktop; Capacitor SQLite outbox on Android POS",
  },
];

