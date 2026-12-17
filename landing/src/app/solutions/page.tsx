import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import ModalProvider from "@/components/ModalProvider";
import { SOLUTIONS } from "@/lib/seo-content";
import { buildOpenGraph, getBreadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Restaurant POS Solutions",
  description:
    "Explore restaurant POS, offline billing, kitchen display, thermal printing, and restaurant billing information for Indian cafes, restaurants, and QSRs.",
  alternates: { canonical: "/solutions/" },
  openGraph: buildOpenGraph({
    title: "Restaurant POS Solutions | Order It Up",
    description:
      "Explore restaurant POS, offline billing, kitchen display, thermal printing, and restaurant billing information for Indian cafes, restaurants, and QSRs.",
    path: "/solutions/",
  }),
};

export default function SolutionsPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Solutions", path: "/solutions/" },
        ])}
      />
      <ModalProvider />
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-orange-700">
          Product solutions
        </p>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-950 sm:text-5xl">
          Restaurant POS workflows and solutions
        </h1>
        <p className="mt-5 max-w-3xl text-base leading-8 text-slate-600">
          Learn about restaurant billing, offline-first operation, thermal
          printing, and kitchen workflows. Review the current Order It Up pilot
          scope and practical checks before adopting any POS system.
        </p>

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {Object.values(SOLUTIONS).map((entry) => (
            <article
              key={entry.slug}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h2 className="text-xl font-bold text-slate-950">{entry.title}</h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">
                {entry.intro}
              </p>
              <Link
                href={`/solutions/${entry.slug}/`}
                className="mt-5 inline-flex text-sm font-bold text-orange-700 hover:text-orange-800"
              >
                Explore solution →
              </Link>
            </article>
          ))}
        </div>
      </main>

      <Footer />
    </div>
  );
}
