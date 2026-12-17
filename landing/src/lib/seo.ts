import { CORE_FEATURES, PRICING_PLANS } from "@/lib/constants";
import { legalConfig } from "@/lib/legal-config";
import { getLandingUrl } from "@/lib/urls";

export const SITE_NAME = "Order It Up";
export const GITHUB_REPO_URL = "https://github.com/Narayaaana11/order-it-up";

export const FAQ_ITEMS = [
  {
    question: "What is Order It Up?",
    answer:
      "Order It Up is an offline-first restaurant operations platform that combines point-of-sale (POS) billing, a kitchen display system (KDS), thermal receipt printing, table management, and optional cloud sync. It is designed for restaurants, cafes, and quick-service counters, and is currently available through an early-access pilot.",
  },
  {
    question: "Does Order It Up work without an internet connection?",
    answer:
      "Yes. Order It Up is designed around local-first workflows: counter billing, local SQLite data storage, LAN kitchen and waiter screens, and direct ESC/POS thermal printing can continue on the restaurant's local system when the internet is unavailable. Optional cloud features such as HQ sync run only when configured.",
  },
  {
    question: "Which hardware and printers does Order It Up support?",
    answer:
      "Order It Up targets ESC/POS 58mm and 80mm thermal printers over USB, Ethernet, or Bluetooth, cash drawers connected through a printer kick port, barcode scanners, and serial or USB weighing scales. Compatibility varies by model, firmware, and connection, so the pilot team confirms each setup before deployment.",
  },
  {
    question: "How much does Order It Up cost?",
    answer:
      "Order It Up lists three plans in Indian rupees: Starter at ₹499 per month (₹4,990 per year) for single-counter cafes, Professional at ₹1,499 per month (₹14,990 per year) for dine-in and QSR kitchens, and Enterprise at ₹3,999 per month (₹39,990 per year) for multi-outlet brands. Pilot onboarding is requested through the website.",
  },
  {
    question: "How do I get access to Order It Up?",
    answer:
      "Submit the request pilot access form on this website with your restaurant type, outlet count, current POS setup, and the workflows or hardware you want to evaluate. The pilot team reviews each request and shares next steps, supported configurations, and an account setup link for approved restaurants.",
  },
  {
    question: "Is Order It Up suitable for GST and VAT billing in India?",
    answer:
      "Order It Up includes configurable billing, tax, receipt, and reporting tools, including itemized GST/VAT-style slips and Tally XML export in the pilot build. It is software, not tax advice: restaurants remain responsible for compliance and should verify outputs with their accountant before using them for statutory filings.",
  },
  {
    question: "Can Order It Up run multiple outlets or sync to the cloud?",
    answer:
      "Optional cloud sync connects local data to a Cloud HQ dashboard when enabled and configured. The Enterprise plan outlines multi-outlet catalogs, inter-branch stock transfers, and consolidated reporting. Cloud features depend on the pilot build and internet availability, while core counter workflows stay local-first.",
  },
  {
    question: "Where can I download the desktop and Android apps?",
    answer:
      "Windows desktop and Android tablet builds are published on the Order It Up GitHub Releases page. Cloud tenant access and supported setup are arranged through pilot onboarding. Check hardware compatibility with the pilot team before relying on a device in live service.",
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
      "Order It Up builds an offline-first restaurant POS, kitchen display system (KDS), thermal printing, and cloud operations platform for restaurants, cafes, and QSRs.",
    email: legalConfig.supportEmail,
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: legalConfig.supportEmail,
        availableLanguage: ["English"],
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
      "Offline-first restaurant POS, KDS, thermal printing, and cloud operations platform.",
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
      "Offline-first restaurant POS with kitchen display system (KDS), ESC/POS thermal printing, table management, inventory, and optional cloud operations.",
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Restaurant Point of Sale Software",
    operatingSystem: "Windows, Android",
    softwareVersion: "1.0.0",
    url: `${siteUrl}/`,
    image: `${siteUrl}/og-image.png`,
    featureList: CORE_FEATURES.map((feature) => feature.title),
    offers: PRICING_PLANS.map((plan) => ({
      "@type": "Offer",
      name: `${plan.name} plan`,
      description: plan.description,
      price: plan.monthlyPrice,
      priceCurrency: "INR",
      availability: "https://schema.org/LimitedAvailability",
      url: `${siteUrl}/#pricing`,
    })),
    publisher: { "@id": `${siteUrl}/#organization` },
    isPartOf: { "@id": `${siteUrl}/#website` },
  };
}

export function getFaqPageSchema() {
  const siteUrl = getLandingUrl();
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${siteUrl}/#faq`,
    mainEntity: FAQ_ITEMS.map((item) => ({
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

export function buildOpenGraph({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}) {
  return {
    title,
    description,
    type: "website" as const,
    siteName: SITE_NAME,
    url: getLandingUrl(path),
    locale: "en_IN",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Order It Up — Offline-First Restaurant POS & KDS",
      },
    ],
  };
}
