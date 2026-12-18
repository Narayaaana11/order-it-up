import { CORE_FEATURES, PRICING_PLANS } from "@/lib/constants";
import { legalConfig } from "@/lib/legal-config";
import { getLandingUrl } from "@/lib/urls";

export const SITE_NAME = "Order It Up";
export const GITHUB_REPO_URL = "https://github.com/Narayaaana11/order-it-up";

export const FAQ_ITEMS = [
  {
    question: "What is Order It Up?",
    answer:
      "Order It Up is a Cloud-connected restaurant operations platform across Web, Desktop POS (Windows/macOS/Linux), Android POS, and iOS/Android—combining POS billing, Kitchen Display System, Waiter App, thermal receipt printing, table & QR ordering, inventory, and Cloudflare D1 sync with zero LAN or WAN setup.",
  },
  {
    question: "Does it need internet, and what happens if internet goes down?",
    answer:
      "Initial sign-in uses Cloud authentication (works over broadband or mobile hotspot) with a maximum 28-day session before auto-logout. Once signed in, if internet drops on Desktop POS or Android POS, the app automatically switches to offline mode, saves all orders, bills, payments, and inventory locally in SQLite end-to-end, and auto-syncs to Cloud as soon as internet reconnects.",
  },
  {
    question: "How much does Order It Up cost, and can I add individual features?",
    answer:
      "Plans start with Starter at ₹499/month (₹4,990/year), Professional at ₹1,499/month (₹14,990/year), and Enterprise at ₹3,999/month (₹39,990/year) with 2 months free on annual billing and a 14-day free trial. You can also add individual modules from the 16-feature catalog (such as extra terminals at ₹199/mo, AI Copilot, or Swiggy/Zomato aggregators) via custom bundles.",
  },
  {
    question: "What is the difference between Free Bill UPI QR and Merchant Gateway UPI?",
    answer:
      "Every plan (including Starter) includes Free Bill UPI QR, which renders a static/VPA QR code on the bill or customer display for manual cashier verification at zero gateway fee. Merchant / Gateway UPI is an optional add-on (included in Enterprise) for automated Razorpay/gateway webhooks and soundbox reconciliation.",
  },
  {
    question: "Does Order It Up support Customer QR Ordering and Android POS?",
    answer:
      "Yes. Professional and Enterprise plans include self-service table QR ordering (with live Cloud order import) and a Customer-Facing Display, alongside our dedicated Android POS app with automatic offline SQLite outbox sync.",
  },
  {
    question: "How does offline commercial licensing work for air-gapped restaurants?",
    answer:
      "Order It Up supports cryptographic Ed25519 offline license tokens (OIU2.*) so high-security or air-gapped outlets can activate terminals and entitlements locally without connecting to external license servers.",
  },
  {
    question: "How are my restaurant data and backups handled?",
    answer:
      "Your operational data lives locally in SQLite WAL with automatic pre-migration backups. When configured, you can also enable real-time Cloudflare D1 sync and automated backups to Amazon S3, Google Drive, or MongoDB.",
  },
  {
    question: "Which thermal printers and OS platforms are supported?",
    answer:
      "Order It Up targets ESC/POS 58mm and 80mm thermal printers over USB, Ethernet LAN, Bluetooth, and Windows Spooler, plus 24V cash drawers, barcode scanners, and weighing scales. Desktop builds target Windows, macOS, and Linux, with Android mobile and tablet companions. Confirm exact hardware compatibility during pilot onboarding.",
  },
  {
    question: "Is Order It Up GST compliant?",
    answer:
      "The platform includes configurable tax packs for India GST and 14+ other countries, along with Z-reports, Tally XML, and SAF-T exports. These tools do not certify statutory compliance—always validate tax rules and sample outputs with your accountant.",
  },
] as const;

export function getOrganizationSchema() {
  const siteUrl = getLandingUrl();
  return {
    "@type": "Organization",
    "@id": `${siteUrl}/#organization`,
    name: SITE_NAME,
    url: `${siteUrl}/`,
    logo: {
      "@type": "ImageObject",
      url: `${siteUrl}/logo.png`,
      width: 512,
      height: 512,
    },
    description:
      "Order It Up develops an early-access offline-first restaurant POS, kitchen display, thermal printing, and cloud operations product for restaurants, cafes, and QSRs in India.",
    email: legalConfig.supportEmail,
    areaServed: {
      "@type": "Country",
      name: "India",
    },
    knowsAbout: [
      "Restaurant point of sale software",
      "Offline restaurant billing workflows",
      "Kitchen Display Systems",
      "ESC/POS thermal printing",
    ],
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: legalConfig.supportEmail,
        availableLanguage: ["English"],
        areaServed: "IN",
      },
    ],
    sameAs: [GITHUB_REPO_URL],
  };
}

export function getWebSiteSchema() {
  const siteUrl = getLandingUrl();
  return {
    "@type": "WebSite",
    "@id": `${siteUrl}/#website`,
    url: `${siteUrl}/`,
    name: SITE_NAME,
    description:
      "Restaurant POS, offline billing, KDS, thermal printing, and optional cloud operations for India.",
    inLanguage: "en-IN",
    publisher: { "@id": `${siteUrl}/#organization` },
  };
}

export function getSoftwareApplicationSchema() {
  const siteUrl = getLandingUrl();
  return {
    "@type": "SoftwareApplication",
    "@id": `${siteUrl}/#software`,
    name: SITE_NAME,
    description:
      "Early-access restaurant POS pilot with local-first billing, KDS, ESC/POS thermal printing, and optional cloud operations.",
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Restaurant Point of Sale Software",
    operatingSystem: "Windows, macOS, Linux, Android",
    softwareVersion: "1.0.0",
    url: `${siteUrl}/`,
    image: `${siteUrl}/og-image.png`,
    inLanguage: "en-IN",
    featureList: CORE_FEATURES.map((feature) => feature.title),
    offers: PRICING_PLANS.map((plan) => ({
      "@type": "Offer",
      name: `${plan.name} plan`,
      description: plan.description,
      price: plan.monthlyPrice,
      priceCurrency: "INR",
      availability: "https://schema.org/LimitedAvailability",
      eligibleRegion: {
        "@type": "Country",
        name: "India",
      },
      url: `${siteUrl}/#pricing`,
    })),
    publisher: { "@id": `${siteUrl}/#organization` },
    isPartOf: { "@id": `${siteUrl}/#website` },
  };
}

export function getFaqPageSchema(
  items: ReadonlyArray<{ question: string; answer: string }> = FAQ_ITEMS,
  idFragment = "/#faq"
) {
  const siteUrl = getLandingUrl();
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${siteUrl}${idFragment}`,
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function getBreadcrumbSchema(
  crumbs: Array<{ name: string; path: string }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: getLandingUrl(crumb.path),
    })),
  };
}

export function getWebPageSchema({
  path,
  title,
  description,
  dateModified,
}: {
  path: string;
  title: string;
  description: string;
  dateModified?: string;
}) {
  const siteUrl = getLandingUrl();
  const url = getLandingUrl(path);
  return {
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: title,
    description,
    inLanguage: "en-IN",
    ...(dateModified ? { dateModified } : {}),
    isPartOf: { "@id": `${siteUrl}/#website` },
    about: { "@id": `${siteUrl}/#software` },
  };
}

export function buildOpenGraph({
  title,
  description,
  path,
  type = "website",
}: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
}) {
  return {
    title,
    description,
    type,
    siteName: SITE_NAME,
    url: getLandingUrl(path),
    locale: "en_IN",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Order It Up — Restaurant POS & KDS",
      },
    ],
  };
}
