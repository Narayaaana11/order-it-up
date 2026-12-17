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
import SearchResources from "@/components/SearchResources";
import CtaSection from "@/components/CtaSection";
import Footer from "@/components/Footer";
import ModalProvider from "@/components/ModalProvider";
import JsonLd from "@/components/JsonLd";
import { buildOpenGraph, getFaqPageSchema } from "@/lib/seo";
export const metadata: Metadata = {
 title: "Restaurant POS Software, Offline Billing & Kitchen Display",
 description: "Order It Up is an early-access restaurant POS pilot for India, exploring local-first billing, kitchen display workflows, compatible thermal printing and optional cloud operations.",
 alternates: { canonical: "/" },
 openGraph: buildOpenGraph({ title: "Order It Up — Restaurant POS, Offline Billing & KDS", description: "Explore local-first restaurant billing, kitchen display workflows, compatible ESC/POS thermal printing and optional cloud operations in the Order It Up pilot.", path: "/" })
};
export default function Home() {
 return <div id="top" className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col selection:bg-orange-500 selection:text-white overflow-x-clip"><JsonLd data={getFaqPageSchema()} /><ModalProvider /><Navbar />
 <main className="flex-1"><Hero /><HardwareMarquee /><TrustMetrics /><FeaturesGrid /><OfflineArchitecture /><UiPreviews /><PricingSection /><RolePersonas /><FAQSection /><SearchResources /><CtaSection /></main><Footer /></div>;
}