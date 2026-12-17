import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import ModalProvider from "@/components/ModalProvider";
import { GUIDES } from "@/lib/seo-content";
import { buildOpenGraph, getBreadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Restaurant POS Guides and Checklists",
  description:
    "Practical guides to restaurant POS selection, offline billing tests, kitchen display systems, thermal printers, tax review, and operating workflows.",
  alternates: { canonical: "/guides/" },
  openGraph: buildOpenGraph({
    title: "Restaurant POS Guides and Checklists | Order It Up",
    description:
      "Practical guides to restaurant POS selection, offline billing tests, kitchen display systems, thermal printers, tax review, and operating workflows.",
    path: "/guides/",
  }),
};

export default function GuidesPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Guides", path: "/guides/" },
        ])}
      />
      <ModalProvider />
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-orange-700">
          Knowledge centre
        </p>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-950 sm:text-5xl">
          Restaurant POS guides and checklists
        </h1>
        <p className="mt-5 max-w-3xl text-base leading-8 text-slate-600">
          Practical, vendor-neutral information to help restaurant owners
          evaluate billing software, offline workflows, kitchen displays, and
          operational requirements.
        </p>

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {Object.values(GUIDES).map((entry) => (
            <article
              key={entry.slug}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h2 className="text-xl font-bold text-slate-950">{entry.title}</h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">
                {entry.intro}
              </p>
              <Link
                href={`/guides/${entry.slug}/`}
                className="mt-5 inline-flex text-sm font-bold text-orange-700 hover:text-orange-800"
              >
                Read guide →
              </Link>
            </article>
          ))}
        </div>
      </main>

      <Footer />
    </div>
  );
}
