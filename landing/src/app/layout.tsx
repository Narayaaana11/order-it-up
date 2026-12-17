import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { getLandingUrl } from "@/lib/urls";
import {
  buildOpenGraph,
  getOrganizationSchema,
  getSoftwareApplicationSchema,
  getWebSiteSchema,
} from "@/lib/seo";
import JsonLd from "@/components/JsonLd";

const LANDING_URL = getLandingUrl();

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteGraph = {
  "@context": "https://schema.org",
  "@graph": [
    getOrganizationSchema(),
    getWebSiteSchema(),
    getSoftwareApplicationSchema(),
  ],
};

const verification: Metadata["verification"] = {
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : {}),
  ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
    ? { other: { "msvalidate.01": process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION } }
    : {}),
};

export const viewport: Viewport = {
  themeColor: "#F8FAFC",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(LANDING_URL),
  applicationName: "Order It Up",
  title: {
    default: "Order It Up | Restaurant POS, Offline Billing & Kitchen Display",
    template: "%s | Order It Up",
  },
  description:
    "Order It Up is an early-access restaurant POS pilot for India, exploring local-first billing, kitchen display workflows, compatible thermal printing, and optional cloud operations.",
  keywords: [
    "restaurant POS software India",
    "restaurant billing software",
    "offline restaurant POS",
    "cafe POS system",
    "kitchen display system",
    "KDS software",
    "restaurant thermal printer billing",
    "ESC/POS POS software",
    "restaurant operations software",
    "GST restaurant billing",
  ],
  authors: [{ name: "Order It Up", url: `${LANDING_URL}/` }],
  creator: "Order It Up",
  publisher: "Order It Up",
  category: "Business Software",
  manifest: "/manifest.json",
  alternates: {
    canonical: "/",
  },
  verification,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: buildOpenGraph({
    title: "Order It Up — Restaurant POS, Offline Billing & Kitchen Display",
    description:
      "Explore local-first restaurant billing, kitchen display workflows, compatible ESC/POS thermal printing, and optional cloud operations in the Order It Up pilot.",
    path: "/",
  }),
  twitter: {
    card: "summary_large_image",
    title: "Order It Up | Restaurant POS, Offline Billing & KDS",
    description:
      "An early-access restaurant POS pilot for India, with local-first billing, KDS, and thermal printing workflows.",
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-IN">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-[#F8FAFC] text-slate-900 min-h-screen selection:bg-orange-500 selection:text-white`}
      >
        <JsonLd data={siteGraph} />
        {children}
      </body>
    </html>
  );
}
