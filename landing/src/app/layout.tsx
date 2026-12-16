import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { getLandingUrl } from "@/lib/urls";

const LANDING_URL = getLandingUrl();

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#F8FAFC",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(LANDING_URL),
  title: "Order It Up | Offline-First Restaurant POS, KDS & Cloud Operations",
  description:
    "Order It Up is an offline-first restaurant POS, kitchen display system (KDS), thermal printing, and cloud operations platform for restaurants, cafes, and QSRs.",
  keywords: [
    "Restaurant POS",
    "Offline POS",
    "Kitchen Display System",
    "KDS",
    "Thermal Printer ESC/POS",
    "Offline-First",
    "Restaurant Billing Software",
  ],
  manifest: "/manifest.json",
  openGraph: {
    title: "Order It Up — Offline-First Restaurant POS & KDS",
    description: "Offline-first restaurant billing, kitchen display system, ESC/POS thermal printing, QR ordering, and cloud sync.",
    type: "website",
    siteName: "Order It Up",
    url: LANDING_URL,
    locale: "en_IN",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Order It Up — Offline-First Restaurant POS & KDS" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Order It Up | Offline-First Restaurant POS & KDS",
    description: "Offline-first restaurant billing, kitchen display system, ESC/POS thermal printing, and cloud sync.",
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
        {children}
      </body>
    </html>
  );
}

