export type ContentEntry = {
  slug: string;
  title: string;
  metaTitle: string;
  description: string;
  intro: string;
  updated: string;
  sections: Array<{
    heading: string;
    paragraphs: string[];
    bullets?: string[];
  }>;
  faqs: Array<{ question: string; answer: string }>;
  related: Array<{ label: string; href: string }>;
};

const updated = "2026-12-18";

export const SOLUTIONS: Record<string, ContentEntry> = {
  "restaurant-pos-software": {
    slug: "restaurant-pos-software",
    title: "Restaurant POS Software for Indian Restaurants",
    metaTitle: "Restaurant POS Software India",
    description:
      "Explore restaurant POS billing, kitchen workflows, thermal printing, and optional cloud operations for cafes, QSRs, and restaurants in India with the Order It Up pilot.",
    intro:
      "Order It Up is an early-access restaurant POS pilot built around local-first counter workflows, kitchen screens, and compatible thermal printers. Learn what it offers and what to test before choosing a POS.",
    updated,
    sections: [
      {
        heading: "What restaurant POS software should do",
        paragraphs: [
          "A restaurant point-of-sale system records orders and payments, produces customer bills, and connects front-of-house work with kitchen preparation. Depending on the product, it may also manage tables, menu modifiers, inventory, staff permissions, and reports.",
          "The right system depends on the restaurant's service model. A single-counter cafe, a dine-in restaurant, and a multi-outlet chain do not have identical requirements.",
        ],
        bullets: [
          "Quick order entry, item modifiers, split bills, and payment records.",
          "Kitchen order tickets or a Kitchen Display System (KDS).",
          "Table, floor, takeaway, and waiter workflows where needed.",
          "Thermal receipt printing with tested printer compatibility.",
          "Shift closure, staff permissions, audit history, and reports.",
        ],
      },
      {
        heading: "How Order It Up is designed",
        paragraphs: [
          "Order It Up is an early-access pilot for restaurants, cafes, and quick-service counters. Its desktop POS uses a local SQLite data layer for supported counter workflows. KDS and waiter screens are designed for communication over the restaurant's local network.",
          "Optional Cloud HQ synchronisation and multi-outlet functions need connectivity and configuration. Feature availability and hardware support depend on the exact pilot build.",
        ],
      },
      {
        heading: "Pricing and pilot access",
        paragraphs: [
          "The website currently lists Starter at ₹499 per month or ₹4,990 per year, Professional at ₹1,499 per month or ₹14,990 per year, and Enterprise at ₹3,999 per month or ₹39,990 per year. Confirm applicable taxes, terms, hardware, onboarding, and features available in your pilot.",
          "Restaurants can request pilot access with their outlet type, counter count, current POS, printer model, and required workflows.",
        ],
      },
      {
        heading: "Evaluate before using it in live service",
        paragraphs: [
          "Ask for a demonstration using your real menu, devices, and a representative service scenario. Do not choose software from a feature list alone.",
        ],
        bullets: [
          "Create, change, hold, split, and refund a test order.",
          "Disconnect internet and test billing, printing, KDS, and waiter workflows separately.",
          "Reconnect and inspect sync status, duplicate handling, and recovery.",
          "Validate GST settings and sample exports with your accountant.",
          "Confirm backups, data export, access controls, and support responsibilities.",
        ],
      },
    ],
    faqs: [
      {
        question: "Does Order It Up work offline?",
        answer:
          "Order It Up is designed around local-first counter workflows using local SQLite storage, with local-network KDS and waiter workflows in supported builds. Optional cloud features need connectivity. Verify each workflow in the exact pilot build.",
      },
      {
        question: "Does Order It Up support GST billing?",
        answer:
          "The pilot includes configurable tax, billing, and reporting tools. These do not certify statutory compliance. Validate configuration and sample outputs with your accountant before production use.",
      },
      {
        question: "Which thermal printers are supported?",
        answer:
          "Order It Up targets compatible ESC/POS 58mm and 80mm printers. Exact compatibility depends on model, firmware, connection, and setup, so confirm your printer with the pilot team.",
      },
      {
        question: "How much does Order It Up cost?",
        answer:
          "The site lists Starter at ₹499/month or ₹4,990/year, Professional at ₹1,499/month or ₹14,990/year, and Enterprise at ₹3,999/month or ₹39,990/year. Confirm taxes, terms, and pilot feature scope with the team.",
      },
    ],
    related: [
      { label: "Offline restaurant POS", href: "/solutions/offline-restaurant-pos/" },
      { label: "Kitchen Display System", href: "/solutions/kitchen-display-system/" },
      {
        label: "Restaurant billing software",
        href: "/solutions/restaurant-billing-software-india/",
      },
      {
        label: "POS buying checklist",
        href: "/guides/restaurant-pos-buying-checklist-india/",
      },
    ],
  },
  "offline-restaurant-pos": {
    slug: "offline-restaurant-pos",
    title: "Offline Restaurant POS: What Should Keep Working?",
    metaTitle: "Offline Restaurant POS Software",
    description:
      "Learn what offline restaurant POS means in practice. Review local billing, kitchen network, printer, payment, and cloud recovery checks for the Order It Up pilot.",
    intro:
      "Offline POS is not a single on/off feature. Test billing, kitchen tickets, printers, payments, and synchronisation separately. Order It Up is designed around local-first core workflows with optional cloud functions.",
    updated,
    sections: [
      {
        heading: "What does offline POS actually mean?",
        paragraphs: [
          "An offline-capable POS should let a restaurant complete defined local tasks when public internet access is lost. That does not automatically mean every integration, payment rail, cloud report, remote dashboard, or online order channel continues working.",
          "Separate local device operation, local-network communication, and internet-dependent services. Ask a vendor to demonstrate each workflow during an outage.",
        ],
        bullets: [
          "Local device: create bills and store transactions on the POS computer.",
          "Local network: send kitchen tickets to KDS screens and orders to waiter devices on the same LAN.",
          "External services: cloud HQ, remote dashboards, online ordering, and third-party integrations may need internet access.",
          "Hardware: printing and cash-drawer behaviour depend on compatible local connections.",
        ],
      },
      {
        heading: "Order It Up local-first design",
        paragraphs: [
          "The Order It Up desktop app uses a local SQLite data layer and is designed to keep supported counter workflows on the restaurant's local system. KDS and waiter interfaces are designed for local-network communication.",
          "Optional Cloud HQ functions require configuration and connectivity. Do not assume cloud dashboards or external integrations remain available during an outage. Confirm exact behaviour in your pilot environment.",
        ],
      },
      {
        heading: "Test the outage and recovery process",
        paragraphs: [
          "Use test data and a non-production environment where possible. Test internet loss separately from Wi-Fi, router, or device failure.",
        ],
        bullets: [
          "Create and print a bill with external internet disconnected.",
          "Send an order from the counter to the KDS over the local network.",
          "Send an order from a waiter device and confirm it reaches the POS.",
          "Test payment recording separately from payment-provider authorisation.",
          "Reconnect and inspect queued jobs, duplicate handling, and sync status.",
          "Restart the POS and check locally saved test transactions remain available.",
        ],
      },
    ],
    faqs: [
      {
        question: "Can a restaurant POS work without Wi-Fi?",
        answer:
          "A POS may continue local billing without Wi-Fi, but separate kitchen and waiter devices usually need a local network to communicate. Test device, LAN, and internet outages independently.",
      },
      {
        question: "Will UPI payments work when the internet is down?",
        answer:
          "Do not assume so. UPI authorisation depends on payment and network services. Recording a payment type locally is not the same as successfully authorising a payment.",
      },
      {
        question: "What is the difference between offline POS and cloud POS?",
        answer:
          "An offline POS keeps defined workflows and data on a local device or network. A cloud POS depends more heavily on remote services. Many systems combine local and cloud functions, so test what each task needs.",
      },
    ],
    related: [
      { label: "Restaurant POS software", href: "/solutions/restaurant-pos-software/" },
      { label: "Kitchen Display System", href: "/solutions/kitchen-display-system/" },
      {
        label: "Offline POS testing checklist",
        href: "/guides/offline-pos-testing-checklist/",
      },
    ],
  },
  "kitchen-display-system": {
    slug: "kitchen-display-system",
    title: "Kitchen Display System (KDS) for Restaurant Orders",
    metaTitle: "Kitchen Display System (KDS) for Restaurants",
    description:
      "Understand restaurant Kitchen Display Systems, kitchen order tickets, station workflows, and local-network KDS evaluation for the Order It Up pilot.",
    intro:
      "A Kitchen Display System turns incoming orders into visible kitchen tickets. Order It Up includes a local-network KDS workflow in supported pilot builds; validate stations, ticket timing, and outage behaviour before rollout.",
    updated,
    sections: [
      {
        heading: "What is a Kitchen Display System?",
        paragraphs: [
          "A Kitchen Display System is a screen-based workflow that shows kitchen orders and lets kitchen staff organise preparation. It can replace or supplement printed kitchen order tickets (KOTs), reduce handoffs, and make ticket status visible to front-of-house staff.",
          "A KDS works well only when the menu, station routing, modifiers, and kitchen team's operating habits are configured correctly.",
        ],
        bullets: [
          "Show clear item names, quantities, and modifiers.",
          "Route items to the correct preparation station where supported.",
          "Track pending, preparing, and ready states.",
          "Make delayed tickets visible to kitchen staff.",
          "Keep front-of-house staff informed when an order is ready.",
        ],
      },
      {
        heading: "Order It Up KDS workflow",
        paragraphs: [
          "Order It Up provides a KDS workflow in supported pilot builds. Its kitchen and waiter screens are designed for local-network communication with the counter POS.",
          "Station routing, SLA alerts, device capacity, and exact ticket actions depend on the build and configuration. Ask the pilot team to demonstrate your menu and preparation stations.",
        ],
      },
      {
        heading: "How to evaluate a KDS",
        paragraphs: [
          "Run a complete order through the counter, kitchen, and service team. A screenshot cannot show whether ticket handling fits a busy service.",
        ],
        bullets: [
          "Send an order with items prepared at different stations.",
          "Check that modifiers, quantities, notes, and allergy information are readable.",
          "Update ticket status and confirm the intended screens receive the change.",
          "Test network interruption and agree on a safe fallback.",
          "Measure ticket visibility and preparation handoff during service.",
        ],
      },
      {
        heading: "KDS or KOT printer?",
        paragraphs: [
          "A KDS displays tickets on screens; a KOT printer produces paper tickets. Some restaurants use one, others use both as a fallback. The right choice depends on kitchen layout, staff training, order volume, network reliability, and operating procedures.",
          "Order It Up also targets direct ESC/POS printing for compatible thermal printers. Confirm the exact printer and fallback setup during onboarding.",
        ],
      },
    ],
    faqs: [
      {
        question: "What does KDS stand for in a restaurant?",
        answer:
          "KDS stands for Kitchen Display System. It is a screen-based workflow that shows kitchen orders and lets staff track preparation status.",
      },
      {
        question: "Does Order It Up have a KDS?",
        answer:
          "The Order It Up pilot includes a local-network KDS workflow in supported builds. Availability and station routing depend on configuration, so request a demonstration using your menu.",
      },
      {
        question: "Can a KDS work without internet?",
        answer:
          "A KDS can work on a local network without public internet when the POS and KDS support local communication. The local router or Wi-Fi may still be required. Test internet and LAN outages separately.",
      },
    ],
    related: [
      { label: "Restaurant POS software", href: "/solutions/restaurant-pos-software/" },
      { label: "Offline restaurant POS", href: "/solutions/offline-restaurant-pos/" },
      {
        label: "POS buying checklist",
        href: "/guides/restaurant-pos-buying-checklist-india/",
      },
    ],
  },
  "restaurant-billing-software-india": {
    slug: "restaurant-billing-software-india",
    title: "Restaurant Billing Software in India",
    metaTitle: "Restaurant Billing Software India",
    description:
      "Explore restaurant billing workflows in India: order entry, itemised receipts, configured GST fields, split payments, and reporting in the Order It Up pilot.",
    intro:
      "Restaurant billing software should make orders, payments, receipts, and end-of-day checks reliable. Order It Up is an early-access POS pilot with local-first billing and configurable tax tools.",
    updated,
    sections: [
      {
        heading: "What restaurant billing software should cover",
        paragraphs: [
          "Restaurant billing software records items, quantities, prices, discounts, payment methods, and bill status. It should make common tasks quick for cashiers while keeping transaction records clear for managers and accountants.",
          "For Indian restaurants, review how tax settings, invoice details, payment settlement, returns, and exports work. Tax treatment depends on the business and transaction; have a qualified accountant review the configuration.",
        ],
        bullets: [
          "Menu-based order entry, item modifiers, and quantity changes.",
          "Split bills and payment-method recording.",
          "Readable itemised receipts and supported printer formats.",
          "Role permissions, cancellation controls, and shift closure.",
          "Reports and exports that can be reconciled with accounting records.",
        ],
      },
      {
        heading: "Billing in the Order It Up pilot",
        paragraphs: [
          "Order It Up is designed around a local desktop billing workflow and local SQLite data storage. Supported workflows include order creation, bill handling, and direct ESC/POS printing on compatible devices.",
          "The pilot includes configurable GST/VAT-style tax and reporting tools. The software does not certify a restaurant's statutory compliance, file tax returns, or replace professional accounting advice.",
        ],
      },
      {
        heading: "Validate tax and invoice output",
        paragraphs: [
          "Prepare sample transactions with your accountant and verify the actual printed and exported output before relying on it.",
        ],
        bullets: [
          "Confirm the outlet's business profile and tax configuration.",
          "Check item-level tax treatment and invoice fields with your accountant.",
          "Test discounts, voids, refunds, and split tenders.",
          "Compare end-of-day totals with provider settlements and cash counts.",
          "Retain sample receipts and reports for implementation sign-off.",
        ],
      },
    ],
    faqs: [
      {
        question: "Does Order It Up support GST billing?",
        answer:
          "The pilot includes configurable GST/VAT billing and reporting tools. Validate tax settings, invoice content, and exports with your accountant before statutory use.",
      },
      {
        question: "Can I print bills on a thermal printer?",
        answer:
          "Order It Up targets compatible ESC/POS 58mm and 80mm thermal printers. Confirm the exact model, interface, and firmware with the pilot team.",
      },
      {
        question: "Is Order It Up fully commercially launched?",
        answer:
          "No. Order It Up is currently presented as an early-access pilot. Access and supported functionality are confirmed through the pilot process.",
      },
    ],
    related: [
      { label: "Restaurant POS software", href: "/solutions/restaurant-pos-software/" },
      { label: "Offline restaurant POS", href: "/solutions/offline-restaurant-pos/" },
      {
        label: "Restaurant POS buying checklist",
        href: "/guides/restaurant-pos-buying-checklist-india/",
      },
    ],
  },
  "thermal-receipt-printing": {
    slug: "thermal-receipt-printing",
    title: "ESC/POS Thermal Receipt & KOT Printing for Restaurants",
    metaTitle: "Thermal Receipt Printing & ESC/POS POS",
    description:
      "Learn how Order It Up targets ESC/POS 58mm and 80mm thermal receipt printing, KOT tickets, and cash-drawer triggers for Indian restaurants.",
    intro:
      "Fast, reliable receipt and kitchen ticket printing is essential at the counter. Order It Up targets direct ESC/POS thermal printing for compatible 58mm and 80mm printers in supported pilot builds.",
    updated,
    sections: [
      {
        heading: "Why direct ESC/POS printing matters",
        paragraphs: [
          "Browser print dialogs slow down cashiers and introduce layout mismatches on narrow thermal rolls. Direct ESC/POS printing sends structured commands to compatible thermal printers for crisp receipts, kitchen order tickets (KOTs), and paper-cut signals.",
          "Because printer firmware and OS drivers vary across manufacturers, every outlet should test its specific printer model and connection type during pilot onboarding.",
        ],
        bullets: [
          "Targets 58mm and 80mm thermal paper widths.",
          "Supports local USB and LAN/Ethernet workflows in supported builds.",
          "Supports cash-drawer kick pulses through compatible printer DK ports.",
          "Separates customer receipt formatting from kitchen KOT formatting.",
        ],
      },
      {
        heading: "Validate your printer during pilot onboarding",
        paragraphs: [
          "Before relying on a printer during peak hours, run a live test with your real menu items, tax lines, and long modifiers.",
        ],
        bullets: [
          "Confirm whether your printer uses 58mm or 80mm paper.",
          "Test USB, Ethernet, or Bluetooth stability over a full shift.",
          "Verify auto-cutter behaviour and cash-drawer kick if connected.",
          "Check receipt readability for item modifiers, totals, and tax breakdowns.",
        ],
      },
    ],
    faqs: [
      {
        question: "Does Order It Up support 58mm and 80mm thermal printers?",
        answer:
          "Order It Up targets compatible ESC/POS 58mm and 80mm thermal printers. Exact compatibility depends on the printer model, firmware, and connection interface, so confirm your hardware during pilot onboarding.",
      },
      {
        question: "Can Order It Up open a cash drawer automatically?",
        answer:
          "In supported setups, Order It Up can send a cash-drawer kick command through a compatible ESC/POS printer's DK/RJ11 port. Test this with your specific printer and drawer hardware.",
      },
      {
        question: "Do I need internet to print a receipt?",
        answer:
          "No. Local USB or local-LAN printer communication does not require public internet access.",
      },
    ],
    related: [
      { label: "ESC/POS printer setup guide", href: "/guides/esc-pos-printer-setup-guide/" },
      { label: "Restaurant billing software", href: "/solutions/restaurant-billing-software-india/" },
      { label: "Kitchen Display System", href: "/solutions/kitchen-display-system/" },
    ],
  },
};

export const GUIDES: Record<string, ContentEntry> = {
  "restaurant-pos-buying-checklist-india": {
    slug: "restaurant-pos-buying-checklist-india",
    title: "Restaurant POS Buying Checklist for India",
    metaTitle: "Restaurant POS Buying Checklist India",
    description:
      "A practical checklist for comparing restaurant POS systems in India: billing, offline use, KDS, printers, tax setup, data export, security, and support.",
    intro:
      "Use this vendor-neutral checklist to compare restaurant POS systems before signing up. Test real orders, outage scenarios, hardware, tax output, and data portability.",
    updated,
    sections: [
      {
        heading: "Start with your service model",
        paragraphs: [
          "Map how orders move through your outlet: counter, table, takeaway, delivery, kitchen, cashier, and end-of-day close. List outlets, counters, kitchen stations, waiter devices, and printers.",
        ],
      },
      {
        heading: "Compare the core capabilities",
        paragraphs: [
          "Use the same checklist for each vendor. Record whether a feature is included, optional, unavailable, or not yet verified.",
        ],
        bullets: [
          "Billing: menu search, modifiers, split bills, discounts, voids, and refunds.",
          "Kitchen: KOT printing, KDS, station routing, ticket status, and order notes.",
          "Payments: cash, card, and UPI recording, settlement reconciliation, and provider dependencies.",
          "Operations: tables, staff roles, shift closures, inventory, and reports.",
          "Hardware: printer model, paper width, interface, barcode scanner, and cash drawer.",
          "Connectivity: local billing, LAN operation, cloud access, and third-party services.",
          "Data: backup, restore, export, deletion, and access controls.",
          "Support: onboarding, training, response times, maintenance, and total cost.",
        ],
      },
      {
        heading: "Run a real demo",
        paragraphs: [
          "Ask each vendor to use your menu and complete a representative service scenario. Include a changed order, split payment, kitchen modifier, receipt reprint, refund, and end-of-day close.",
          "If offline operation matters, disconnect the internet and local network separately. Confirm precisely what continues, what pauses, and how queued information is recovered.",
        ],
      },
      {
        heading: "Check tax and commercial terms",
        paragraphs: [
          "Ask how tax profiles are configured and who validates them. Give sample bills and exports to your accountant before statutory use.",
          "Compare the full cost: onboarding, hardware, integrations, support, data migration, extra terminals, payment costs, renewal terms, and applicable taxes.",
        ],
      },
    ],
    faqs: [
      {
        question: "What is the most important feature in restaurant POS software?",
        answer:
          "Start with reliable billing and payment records, then test the kitchen, printer, table, inventory, and reporting workflows your restaurant actually uses.",
      },
      {
        question: "Should I choose a cloud POS or offline POS?",
        answer:
          "Choose based on what must keep working during connectivity problems. Compare local billing, LAN workflows, cloud dependencies, sync recovery, and remote access.",
      },
      {
        question: "How do I compare restaurant POS pricing?",
        answer:
          "Compare total cost over the same period, including software, taxes, hardware, onboarding, extra terminals, integrations, support, data migration, and renewal terms.",
      },
    ],
    related: [
      { label: "Restaurant POS software", href: "/solutions/restaurant-pos-software/" },
      { label: "Offline POS testing checklist", href: "/guides/offline-pos-testing-checklist/" },
      { label: "Kitchen Display System", href: "/solutions/kitchen-display-system/" },
    ],
  },
  "offline-pos-testing-checklist": {
    slug: "offline-pos-testing-checklist",
    title: "How to Test an Offline Restaurant POS",
    metaTitle: "Offline POS Testing Checklist",
    description:
      "A step-by-step checklist to test POS billing, kitchen screens, waiter devices, printers, payments, and sync recovery when internet access is interrupted.",
    intro:
      "A useful offline test separates the POS device, restaurant LAN, and external services. Follow this checklist before relying on any restaurant POS during a connection outage.",
    updated,
    sections: [
      {
        heading: "Define the outage",
        paragraphs: [
          "Internet loss, Wi-Fi failure, router failure, and a POS computer restart are different events. Test each separately and document the expected outcome with your vendor. Use test data and a non-production environment where possible.",
        ],
      },
      {
        heading: "Test the POS device",
        paragraphs: [
          "With external internet disconnected, verify the tasks that should stay on the local computer.",
        ],
        bullets: [
          "Create a test order and apply a modifier or discount.",
          "Print a receipt on the configured local printer.",
          "Hold and recall the order, then restart the application.",
          "Confirm the transaction remains available and its audit record is understandable.",
        ],
      },
      {
        heading: "Test the restaurant LAN",
        paragraphs: [
          "Keep the local router running while the internet is disconnected, then check kitchen and waiter devices.",
        ],
        bullets: [
          "Send an order from the counter to the KDS.",
          "Send an order from a waiter device to the POS.",
          "Update ticket status and confirm the intended screens receive the change.",
          "Repeat with Wi-Fi or router connectivity interrupted and record the difference.",
        ],
      },
      {
        heading: "Test recovery after reconnecting",
        paragraphs: ["Review more than the green online indicator."],
        bullets: [
          "Check sync status and timestamps.",
          "Look for duplicate, missing, or conflicting transactions.",
          "Verify totals against local records and provider settlements.",
          "Confirm failed jobs can be retried or escalated.",
          "Record who owns support when recovery does not complete.",
        ],
      },
    ],
    faqs: [
      {
        question: "How do I test offline billing?",
        answer:
          "Disconnect external internet in a controlled test, create and print an order, restart the POS, and verify the local transaction remains. Then test kitchen and cloud functions separately.",
      },
      {
        question: "Does offline POS mean UPI and card payments work offline?",
        answer:
          "No. Payment authorisation generally depends on payment networks and providers. Recording a payment type locally does not guarantee a successful payment.",
      },
      {
        question: "Why test Wi-Fi separately from internet?",
        answer:
          "A restaurant LAN can connect the POS, kitchen, and waiter devices without public internet. If the router or Wi-Fi fails, those devices may no longer communicate even though the POS computer still works.",
      },
    ],
    related: [
      { label: "Offline restaurant POS", href: "/solutions/offline-restaurant-pos/" },
      {
        label: "Restaurant POS buying checklist",
        href: "/guides/restaurant-pos-buying-checklist-india/",
      },
      { label: "Kitchen Display System", href: "/solutions/kitchen-display-system/" },
    ],
  },
  "esc-pos-printer-setup-guide": {
    slug: "esc-pos-printer-setup-guide",
    title: "ESC/POS Thermal Printer Setup Guide for Restaurants",
    metaTitle: "ESC/POS Thermal Printer Setup Guide",
    description:
      "Practical checklist for choosing and testing 58mm or 80mm ESC/POS thermal printers, USB/LAN connections, and cash drawers with your restaurant POS.",
    intro:
      "Thermal printer issues cause bottlenecks at the billing counter and kitchen pass. Use this guide to verify paper width, connection type, character encoding, and cash-drawer triggers before go-live.",
    updated,
    sections: [
      {
        heading: "Choose the right connection type",
        paragraphs: [
          "Counter receipt printers usually connect over USB or Ethernet LAN, while kitchen printers often use Ethernet LAN so they can sit away from the counter computer. Bluetooth printers are generally reserved for portable setups.",
        ],
        bullets: [
          "USB: simple for a single counter printer connected directly to the POS PC.",
          "Ethernet LAN: best for kitchen printers and shared multi-terminal setups; assign a static local IP.",
          "Bluetooth: check pairing stability and OS support before relying on it for peak service.",
        ],
      },
      {
        heading: "Check 58mm vs 80mm paper width",
        paragraphs: [
          "58mm rolls are compact and common for small cafes, while 80mm rolls provide wider columns for itemised GST receipts, modifiers, and clearer kitchen tickets.",
          "Always configure your POS receipt template to match the physical roll width so text does not wrap awkwardly or clip.",
        ],
      },
      {
        heading: "Verify cash drawer and cutter behaviour",
        paragraphs: [
          "Most POS cash drawers connect via an RJ11/RJ12 cable into the thermal printer's DK (drawer kick) port rather than directly into the computer.",
        ],
        bullets: [
          "Confirm the drawer solenoid voltage matches the printer (commonly 24V).",
          "Test that the drawer opens only on the configured payment or shift actions.",
          "Verify partial or full paper cut commands work cleanly without jamming.",
        ],
      },
    ],
    faqs: [
      {
        question: "What is ESC/POS?",
        answer:
          "ESC/POS is a widely used command protocol created by Epson for controlling thermal receipt and kitchen printers, including text formatting, paper cuts, and cash-drawer pulses.",
      },
      {
        question: "Should I use 58mm or 80mm thermal paper?",
        answer:
          "Use 80mm if you print detailed itemised bills, tax breakdowns, or kitchen tickets that need high readability. Use 58mm only for compact counters where narrow receipts are acceptable.",
      },
      {
        question: "Why should a LAN printer have a static IP?",
        answer:
          "If a router reassigns a printer's IP address via DHCP after a power cut, the POS may lose connection to the printer until reconfigured. A static IP or DHCP reservation prevents this.",
      },
    ],
    related: [
      { label: "Thermal receipt printing", href: "/solutions/thermal-receipt-printing/" },
      { label: "Offline POS testing checklist", href: "/guides/offline-pos-testing-checklist/" },
      { label: "Restaurant billing software", href: "/solutions/restaurant-billing-software-india/" },
    ],
  },
};
