"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useControlPlane } from "@/lib/control-plane-store";

interface AddonItem {
  id: string;
  name: string;
  description: string;
  price: number;
}

const ADDONS: AddonItem[] = [
  { id: "aiCopilot", name: "AI Copilot & Insights", description: "Menu optimization & smart order insights", price: 499 },
  { id: "kdsStations", name: "KDS (Kitchen Display System)", description: "Real-time ticket routing", price: 299 },
  { id: "merchantUpi", name: "Merchant / Gateway UPI", description: "Dynamic QR & instant settlement", price: 299 },
  { id: "multiTerminal", name: "Multi-Terminal POS", description: "Sync across multiple POS counters", price: 199 },
  { id: "whatsappReceipts", name: "WhatsApp Receipts & Bot", description: "Automated digital bills & alerts", price: 299 },
  { id: "inventoryTracking", name: "Inventory, Recipes & Vendors", description: "Raw material & stock tracking", price: 399 },
  { id: "onlineAggregators", name: "Online Aggregators (Swiggy / Zomato)", description: "Zomato & Swiggy two-way menu/order bridge", price: 499 },
  { id: "loyaltyGiftCards", name: "Loyalty, Gift Cards & CRM", description: "Points, tiers & repeat guest rewards", price: 299 },
  { id: "cloudSync", name: "Cloud Sync & Backups", description: "Real-time Cloud D1 sync & automated backups", price: 299 },
];

const CORE_PRICE = 499;

export default function PublicPosRequestPage() {
  const { addLead } = useControlPlane();

  const [contactName, setContactName] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("IN");
  const [businessType, setBusinessType] = useState<"restaurant" | "cafe" | "qsr" | "bar" | "other">("qsr");
  const [outlets, setOutlets] = useState(1);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([
    "aiCopilot",
    "kdsStations",
  ]);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedLeadId, setSubmittedLeadId] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `pilot-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  const toggleAddon = (id: string) => {
    setSelectedAddons((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const monthlyPerOutlet = useMemo(() => {
    const addonSum = ADDONS.filter((a) => selectedAddons.includes(a.id)).reduce(
      (sum, a) => sum + a.price,
      0
    );
    return CORE_PRICE + addonSum;
  }, [selectedAddons]);

  const totalMonthly = monthlyPerOutlet * Math.max(1, outlets);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanContact = contactName.trim();
    const cleanRestaurant = restaurantName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();
    const cleanCity = city.trim();

    if (!cleanContact || !cleanRestaurant) {
      setSubmitError("Contact name and restaurant name are required.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setSubmitError("Please enter a valid email address.");
      return;
    }
    if (cleanPhone && !/^[+0-9().\s-]+$/.test(cleanPhone)) {
      setSubmitError("Phone number may only contain digits, spaces, +, -, and parentheses.");
      return;
    }
    if (!Number.isInteger(outlets) || outlets < 1 || outlets > 10000) {
      setSubmitError("Outlet count must be an integer between 1 and 10,000.");
      return;
    }
    if (!privacyConsent) {
      setSubmitError("You must accept the privacy policy and contact consent to submit.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const createdId = await addLead({
        contactName: cleanContact,
        restaurantName: cleanRestaurant,
        email: cleanEmail,
        phone: cleanPhone,
        city: cleanCity,
        country,
        businessType,
        outlets,
        modules: selectedAddons,
        consent: true,
        idempotencyKey,
      });
      setSubmittedLeadId(createdId);
      setIdempotencyKey(
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `pilot-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      );
    } catch (err: any) {
      setSubmitError(err?.message || "Could not submit POS request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased">
      {/* Header */}
      <header className="w-full bg-white/85 backdrop-blur-md sticky top-0 z-30 border-b border-slate-200/70">
        <div className="flex items-center justify-between w-full max-w-7xl mx-auto px-6 py-4">
          <Link href="/overview/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-lg bg-[#F07928] flex items-center justify-center text-white shadow-sm group-hover:scale-95 transition-transform duration-150">
              <span className="material-symbols-outlined icon-filled text-xl">
                restaurant_menu
              </span>
            </div>
            <span className="font-display text-xl font-bold tracking-tight text-slate-900">
              Order It Up
            </span>
          </Link>

          <Link
            href="/overview/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
          >
            <span className="material-symbols-outlined text-lg">arrow_back</span>
            <span>Control Plane</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full px-4 sm:px-6 py-12 md:py-16">
        <div className="max-w-2xl mx-auto text-center mb-10 md:mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F07928]/10 text-[#F07928] text-xs font-mono-tech font-semibold mb-4">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F07928]" />
            <span>PILOT SETUP &amp; MODULAR PRICING</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-slate-900 mb-4">
            Configure Your Restaurant POS
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed">
            Tailor your point-of-sale stack with only the modules your floor and kitchen need,
            and request a guided pilot setup from our onboarding team.
          </p>
        </div>

        {/* Main Configuration Card */}
        <div className="bg-white rounded-3xl border border-slate-200 p-8 md:p-12 max-w-4xl mx-auto shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-10">
            {/* Section 1: Restaurant & Contact Details */}
            <div>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Restaurant &amp; Contact Details
                  </h2>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Tell us about your venue so we can prepare your pilot environment.
                  </p>
                </div>
                <span className="hidden sm:inline-block font-mono-tech text-xs text-slate-400 bg-slate-100 px-2.5 py-1 rounded-md">
                  STEP 01 / 02
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="contact-name">
                    Contact Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="e.g. Aarav Mehta"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="restaurant-name">
                    Restaurant Name
                  </label>
                  <input
                    id="restaurant-name"
                    type="text"
                    required
                    value={restaurantName}
                    onChange={(e) => setRestaurantName(e.target.value)}
                    placeholder="e.g. Saffron & Hearth"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="email">
                    Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="aarav@saffronhearth.in"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="phone">
                    Phone
                  </label>
                  <input
                    id="phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="city">
                    City
                  </label>
                  <input
                    id="city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Bengaluru"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="country">
                    Country
                  </label>
                  <select
                    id="country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  >
                    <option value="IN">India</option>
                    <option value="AE">United Arab Emirates</option>
                    <option value="SG">Singapore</option>
                    <option value="GB">United Kingdom</option>
                    <option value="US">United States</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="business-type">
                    Business Type
                  </label>
                  <select
                    id="business-type"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value as "restaurant" | "cafe" | "qsr" | "bar" | "other")}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  >
                    <option value="restaurant">Fine Dining / Full-Service Restaurant</option>
                    <option value="qsr">QSR / Fast Casual</option>
                    <option value="cafe">Cafe / Bakery</option>
                    <option value="bar">Bar &amp; Brewery</option>
                    <option value="other">Cloud Kitchen / Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="outlets">
                    Outlets
                  </label>
                  <input
                    id="outlets"
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={outlets}
                    onChange={(e) => setOutlets(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm font-mono-tech tabular-nums text-slate-900 focus:border-[#F07928] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F07928]/20 transition-all"
                  />
                </div>
              </div>
            </div>

            <hr className="border-slate-200" />

            {/* Section 2: Core POS Banner & Add-ons */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-emerald-50 border border-emerald-200 px-5 py-4 mb-8">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-lg">verified</span>
                  </div>
                  <span className="text-sm font-semibold text-emerald-950">
                    Core POS + Free Bill UPI QR Always Included
                  </span>
                </div>
                <span className="font-mono-tech text-sm font-bold text-emerald-800 bg-emerald-100 px-3 py-1 rounded-lg self-start sm:self-auto">
                  ₹{CORE_PRICE}/mo
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Select Modular Add-Ons
                  </h2>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Click any module to include it in your POS configuration.
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <span className="text-xs text-slate-500 block">
                    Estimated Monthly Total ({outlets} {outlets === 1 ? "outlet" : "outlets"})
                  </span>
                  <span className="font-mono-tech text-xl font-bold text-slate-900 tabular-nums">
                    ₹{totalMonthly.toLocaleString("en-IN")}/mo
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {ADDONS.map((addon) => {
                  const active = selectedAddons.includes(addon.id);
                  return (
                    <button
                      key={addon.id}
                      type="button"
                      onClick={() => toggleAddon(addon.id)}
                      className={`text-left relative flex flex-col justify-between rounded-2xl p-4 transition-all duration-150 select-none ${
                        active
                          ? "border-2 border-[#F07928] bg-[#F07928]/5"
                          : "border border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <span className="text-sm font-semibold text-slate-900 leading-snug">
                            {addon.name}
                          </span>
                          <span
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                              active
                                ? "bg-[#F07928] text-white"
                                : "border border-slate-300 bg-white text-transparent"
                            }`}
                          >
                            <span className="material-symbols-outlined text-sm font-bold">
                              check
                            </span>
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed mb-4">
                          {addon.description}
                        </p>
                      </div>
                      <div
                        className={`font-mono-tech text-xs font-semibold ${
                          active ? "text-[#F07928]" : "text-slate-700"
                        }`}
                      >
                        ₹{addon.price}/mo
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <hr className="border-slate-200" />

            {/* Section 3: Consent & Submit */}
            <div className="space-y-6">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={privacyConsent}
                  onChange={(e) => setPrivacyConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#F07928] focus:ring-[#F07928]/30"
                />
                <span className="text-sm text-slate-600 leading-relaxed">
                  I agree to Order It Up's{" "}
                  <span className="text-slate-900 font-medium underline underline-offset-2">
                    Privacy Policy
                  </span>{" "}
                  and consent to being contacted regarding my POS setup request.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#F07928] px-6 py-4 text-base font-semibold text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-75"
              >
                <span>{submitting ? "Submitting to Cloud API..." : "Send POS Request"}</span>
                <span className="material-symbols-outlined text-lg">arrow_forward</span>
              </button>

              {submitError && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
                  {submitError}
                </div>
              )}

              {submittedLeadId && (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-emerald-600">
                      check_circle
                    </span>
                    <span>
                      Request <strong className="font-mono-tech">{submittedLeadId}</strong> received!
                      Your lead is now live in the Founder CRM pipeline.
                    </span>
                  </div>
                  <Link
                    href="/leads/"
                    className="text-xs font-semibold text-emerald-800 underline underline-offset-2 shrink-0"
                  >
                    Open in CRM Pipeline →
                  </Link>
                </div>
              )}
            </div>
          </form>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full bg-white border-t border-slate-200/70 mt-auto">
        <div className="flex flex-col sm:flex-row items-center justify-between w-full max-w-7xl mx-auto px-6 py-6 gap-4 text-xs text-slate-500">
          <p>© 2026 Order It Up. All rights reserved. SOC2 Type II &amp; End-to-End Encrypted.</p>
          <div className="flex items-center gap-6">
            <span className="hover:text-slate-900 transition-colors">Security</span>
            <span className="hover:text-slate-900 transition-colors">Privacy Policy</span>
            <span className="hover:text-slate-900 transition-colors">Terms of Service</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
