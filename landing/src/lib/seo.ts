import { CORE_FEATURES, PRICING_PLANS } from "@/lib/constants";
import { legalConfig } from "@/lib/legal-config";
import { getLandingUrl } from "@/lib/urls";

export const SITE_NAME = "Order It Up";
export const GITHUB_REPO_URL = "https://github.com/Narayaaana11/order-it-up";

export const FAQ_ITEMS = [
  {
    question: "What is Order It Up?",
    answer:
      "Order It Up is an offline-first restaurant operations platform combining POS billing, a kitchen display system, thermal receipt printing, table management, and optional cloud sync. It is designed for restaurants, cafes, and quick-service counters and is currently an early-access pilot.",
  },
  {
    question: "Does Order It Up work without internet?",
    answer:
      "Order It Up is designed around local-first counter workflows with local SQLite storage and local-network kitchen and waiter screens. Optional cloud features need connectivity and configuration.",
  },
  {
    question: "Which printers does Order It Up support?",
    answer:
      "Order It Up targets ESC/POS 58mm and 80mm thermal printers over supported connections. Compatibility varies by model, firmware, and setup, so confirm each device during pilot onboarding.",
  },
  {
    question: "How much does Order It Up cost?",
    answer:
      "The site lists Starter at ₹499/month or ₹4,990/year, Professional at ₹1,499/month or ₹14,990/year, and Enterprise at ₹3,999/month or ₹39,990/year. Confirm taxes, terms, and pilot feature availability.",
  },
  {
    question: "Is Order It Up GST compliant?",
    answer:
      "The pilot includes configurable tax and reporting tools. These do not certify statutory compliance. Restaurants should validate configuration and sample outputs with their accountant.",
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
    operatingSystem: "Windows, Android",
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
