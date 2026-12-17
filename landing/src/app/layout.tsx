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

export const viewport: Viewport = {
  themeColor: "#F8FAFC",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(LANDING_URL),
  applicationName: "Order It Up",
  title: "Order It Up | Offline-First Restaurant POS, KDS & Cloud Operations",
  description:
    "Order It Up is an offline-first restaurant POS, kitchen display system (KDS), thermal printing, and cloud operations platform for restaurants, cafes, and QSRs.",
  keywords: [
    "Restaurant POS",
    "Offline POS",
    "Offline-first restaurant billing software",
    "Kitchen Display System",
    "KDS",
    "Restaurant billing software India",
    "Thermal Printer ESC/POS",
    "Restaurant management software",
    "Cloud POS",
    "QR table ordering",
    "GST restaurant billing",
  ],
  authors: [{ name: "Order It Up", url: `${LANDING_URL}/` }],
  creator: "Order It Up",
  publisher: "Order It Up",
  category: "Business Software",
  manifest: "/manifest.json",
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
    title: "Order It Up — Offline-First Restaurant POS & KDS",
    description:
      "Offline-first restaurant billing, kitchen display system, ESC/POS thermal printing, QR ordering, and cloud sync.",
    path: "/",
  }),
  twitter: {
    card: "summary_large_image",
    title: "Order It Up | Offline-First Restaurant POS & KDS",
    description:
      "Offline-first restaurant billing, kitchen display system, ESC/POS thermal printing, and cloud sync.",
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
