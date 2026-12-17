import type { Metadata } from "next";
import React from "react";
import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import HardwareMarquee from "@/components/HardwareMarquee";
import TrustMetrics from "@/components/TrustMetrics";
import FeaturesGrid from "@/components/FeaturesGrid";
import PricingSection from "@/components/PricingSection";
import OfflineArchitecture from "@/components/OfflineArchitecture";
import UiPreviews from "@/components/UiPreviews";
import RolePersonas from "@/components/RolePersonas";
import FAQSection from "@/components/FAQSection";
import CtaSection from "@/components/CtaSection";
import Footer from "@/components/Footer";
import ModalProvider from "@/components/ModalProvider";
import JsonLd from "@/components/JsonLd";
import { buildOpenGraph, getFaqPageSchema } from "@/lib/seo";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
  openGraph: buildOpenGraph({
    title: "Order It Up — Offline-First Restaurant POS & KDS",
    description:
      "Offline-first restaurant billing, kitchen display system, ESC/POS thermal printing, QR ordering, and cloud sync.",
    path: "/",
  }),
};

export default function Home() {
  return (
    <div id="top" className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col selection:bg-orange-500 selection:text-white overflow-x-clip">
      <JsonLd data={getFaqPageSchema()} />

      {/* Central Modal & Download Notification Provider */}
      <ModalProvider />

      {/* Top Navigation */}
      <Navbar />

      {/* Main Content Area */}
      <main className="flex-1">
        {/* Hero Section with Value Proposition and Ambient Lighting */}
        <Hero />

        {/* Hardware & Offline Protocol Infinite Marquee Ticker */}
        <HardwareMarquee />

        {/* High-Contrast Trust & Performance Metrics Ribbon */}
        <TrustMetrics />

        {/* 6-Card POS Feature Grid */}
        <FeaturesGrid />

        {/* Offline-First Architecture Breakdown & Live Telemetry Simulator */}
        <OfflineArchitecture />

        {/* Realistic Interactive UI Previews: Cart Simulator, KDS Ticket, Thermal Receipt */}
        <UiPreviews />

        {/* Subscription Plans & Pricing */}
        <PricingSection />

        {/* Multi-Role Operational Personas */}
        <RolePersonas />

        {/* Frequently Asked Questions (AEO/GEO) */}
        <FAQSection />

        {/* Call to Action & Download Platforms */}
        <CtaSection />
      </main>

      {/* Complete Footer */}
      <Footer />
    </div>
  );
}
