import type { Metadata, Viewport } from "next";
import { Public_Sans, Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const viewport: Viewport = {
  themeColor: "#F8F7F6",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_OIU_TEAM_URL || "https://orderitup-team.pages.dev"),
  title: "Order It Up — Founder Control Plane & CRM",
  description:
    "Platform-wide operations, tenant directory, lead pipeline, modular quote builder, webhook recovery, and incident monitoring for Order It Up.",
  manifest: "/manifest.json",
  openGraph: {
    title: "Order It Up — Founder Control Plane & CRM",
    description: "Platform-wide operations, tenant directory, lead pipeline, and incident monitoring for Order It Up.",
    type: "website",
    siteName: "Order It Up",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Order It Up Control Plane" }],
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
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        className={`${publicSans.variable} ${inter.variable} ${jetbrainsMono.variable} antialiased bg-[#f8f7f6] text-slate-900 min-h-screen selection:bg-[#F07928]/20 selection:text-[#F07928]`}
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
