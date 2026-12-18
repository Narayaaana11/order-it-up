import { CORE_FEATURES, PRICING_PLANS } from "@/lib/constants";
import { legalConfig } from "@/lib/legal-config";
import { getLandingUrl } from "@/lib/urls";

export const SITE_NAME = "Order It Up";
export const GITHUB_REPO_URL = "https://github.com/Narayaaana11/order-it-up";

export const FAQ_ITEMS = [
  {
    question: "What is Order It Up?",
    answer:
      "Order It Up is an early-access restaurant POS and operations product for restaurants, cafes and quick-service counters in India. Supported Desktop and Android POS builds use local SQLite for eligible counter workflows. Kitchen Display and waiter workflows use the restaurant local network where that deployment is enabled. Optional Cloud HQ, remote synchronization and off-site backups require internet connectivity, authorization and configuration. Feature availability varies by build.",
  },
  {
    question: "Does it need internet, and what happens if internet goes down?",
    answer:
      "Account sign-in and connected Cloud features require internet access. Supported Desktop and Android POS builds can continue eligible local counter workflows using SQLite during an internet outage. Reconnection and sync behaviour depend on the installed build and configuration. A local Wi-Fi or LAN outage is different from an internet outage and may interrupt communication between POS, kitchen and waiter devices. Test both scenarios with sample data before live use.",
  },
  {
    question: "How much does Order It Up cost, and can I add individual features?",
    answer:
      "The website lists indicative planning prices: Starter ₹499/month or ₹4,990/year, Professional ₹1,499/month or ₹14,990/year, and Enterprise ₹3,999/month or ₹39,990/year. The current product is an invitation-based early-access pilot; these listings are not a live checkout or automatic free-trial offer. Final price, taxes, entitlements, onboarding and available modules are confirmed during pilot discussions.",
  },
  {
    question: "What is the difference between Free Bill UPI QR and Merchant Gateway UPI?",
    answer:
      "Free Bill UPI QR refers to a static or VPA QR display with manual cashier verification; it does not itself verify payment settlement. Merchant or gateway UPI describes an optional provider integration for automated payment verification. Availability depends on the pilot build, provider configuration and approval. Always confirm receipt of funds with the payment provider or bank.",
  },
  {
    question: "Does Order It Up support Customer QR Ordering and Android POS?",
    answer:
      "Customer QR ordering and Android POS are part of the product capability catalogue. Their availability, supported devices and plan entitlements depend on the pilot build and deployment. Request pilot access to confirm the exact workflow before relying on it.",
  },
  {
    question: "Does Order It Up support air-gapped or offline commercial licensing?",
    answer:
      "The repository contains Ed25519-based offline license-verification components, but that does not guarantee that an air-gapped activation workflow is enabled in every customer release. Ask the pilot team to confirm the exact release, supported limits and activation procedure before planning an offline deployment.",
  },
  {
    question: "How are restaurant data and backups handled?",
    answer:
      "Supported local POS builds use SQLite for local operational data. Optional Cloud synchronization and external backup destinations depend on deployment configuration and enabled features. Backup retention, destination, restore procedures and data-processing arrangements must be confirmed for the specific pilot setup. Keep an independent backup and test restoration before using the system for live operations.",
  },
  {
    question: "Which thermal printers and operating systems are supported?",
    answer:
      "The pilot targets compatible ESC/POS 58mm and 80mm printers over supported USB, Ethernet and Bluetooth connections, plus compatible cash drawers, barcode scanners and weighing scales. Desktop builds target Windows, macOS and Linux, with Android POS in supported builds. Exact compatibility depends on model, firmware, driver, operating-system version and setup; confirm your hardware during onboarding.",
  },
  {
    question: "Is Order It Up GST compliant?",
    answer:
      "Order It Up includes configurable GST and other tax/reporting tools, along with operational reports and accounting exports in supported builds. These tools do not certify statutory compliance or replace an accountant. The restaurant must verify registration, classifications, rates, invoice fields and filings against current rules and professional advice.",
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
    ...(legalConfig.supportEmail ? { email: legalConfig.supportEmail } : {}),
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
    ...(legalConfig.supportEmail
      ? {
          contactPoint: [
            {
              "@type": "ContactPoint",
              contactType: "customer support",
              email: legalConfig.supportEmail,
              availableLanguage: ["English"],
              areaServed: "IN",
            },
          ],
        }
      : {}),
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
      description: `${plan.description} Indicative pilot pricing only; confirm availability, taxes, onboarding and final terms with the pilot team.`,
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
