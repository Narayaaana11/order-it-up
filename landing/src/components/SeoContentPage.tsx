import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import ModalProvider from "@/components/ModalProvider";
import type { ContentEntry } from "@/lib/seo-content";
import {
  getBreadcrumbSchema,
  getFaqPageSchema,
  getWebPageSchema,
} from "@/lib/seo";
import { getLandingUrl } from "@/lib/urls";

type Props = {
  entry: ContentEntry;
  sectionLabel: string;
  basePath: string;
};

export default function SeoContentPage({
  entry,
  sectionLabel,
  basePath,
}: Props) {
  const path = `${basePath}${entry.slug}/`;
  const breadcrumb = getBreadcrumbSchema([
    { name: "Home", path: "/" },
    { name: sectionLabel, path: basePath },
    { name: entry.title, path },
  ]);
  const faqSchema = getFaqPageSchema(entry.faqs, `${path}#faq`);
  const webPageSchema = getWebPageSchema({
    path,
    title: entry.title,
    description: entry.description,
    dateModified: entry.updated,
  });

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      webPageSchema,
      {
        "@type": "BreadcrumbList",
        "@id": `${getLandingUrl(path)}#breadcrumb`,
        itemListElement: breadcrumb.itemListElement,
      },
      {
        "@type": "FAQPage",
        "@id": faqSchema["@id"],
        mainEntity: faqSchema.mainEntity,
      },
    ],
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <JsonLd data={graph} />
      <ModalProvider />
      <Navbar />

      <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-slate-500">
          <Link href="/" className="hover:text-orange-700">
            Home
          </Link>
          <span aria-hidden="true" className="mx-2">
            /
          </span>
          <Link href={basePath} className="hover:text-orange-700">
            {sectionLabel}
          </Link>
          <span aria-hidden="true" className="mx-2">
            /
          </span>
          <span className="text-slate-700">{entry.title}</span>
        </nav>

        <header className="rounded-3xl border border-orange-100 bg-white p-6 shadow-sm sm:p-10">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-orange-700">
            {sectionLabel}
          </p>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-950 sm:text-5xl">
            {entry.title}
          </h1>
          <p className="mt-5 max-w-3xl text-base leading-8 text-slate-600 sm:text-lg">
            {entry.intro}
          </p>
          <p className="mt-5 text-xs text-slate-500">
            Reviewed {entry.updated} · Order It Up product information · Early-access pilot
          </p>
        </header>

        <article className="mt-10 space-y-10">
          <section className="rounded-2xl border border-slate-200 bg-orange-50/60 p-6">
            <h2 className="text-lg font-bold text-slate-950">In brief</h2>
            <p className="mt-2 text-sm leading-7 text-slate-700">{entry.intro}</p>
          </section>

          {entry.sections.map((section) => (
            <section
              key={section.heading}
              className="border-b border-slate-200 pb-9 last:border-0"
            >
              <h2 className="text-2xl font-bold tracking-tight text-slate-950">
                {section.heading}
              </h2>
              <div className="mt-4 space-y-4">
                {section.paragraphs.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="text-base leading-8 text-slate-700"
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
              {section.bullets && (
                <ul className="mt-5 list-disc space-y-2.5 pl-6 text-base leading-7 text-slate-700 marker:text-orange-600">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <section className="border-t border-slate-200 pt-9">
            <h2 className="text-2xl font-bold text-slate-950">
              Frequently asked questions
            </h2>
            <div className="mt-5 space-y-3">
              {entry.faqs.map((faq) => (
                <details
                  key={faq.question}
                  className="group rounded-xl border border-slate-200 bg-white p-5"
                >
                  <summary className="cursor-pointer list-none font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
                    {faq.question}
                  </summary>
                  <p className="mt-3 text-sm leading-7 text-slate-600">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <section className="rounded-3xl bg-slate-950 p-7 text-white sm:p-9">
            <h2 className="text-2xl font-bold">
              Evaluate Order It Up with your restaurant workflow
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300">
              Order It Up is in an early-access pilot. Share your outlet type,
              menu, devices, and required workflow so the team can confirm
              whether the current build is a fit.
            </p>
            <Link
              href="/request-access/"
              className="mt-6 inline-flex rounded-xl bg-orange-600 px-5 py-3 text-sm font-bold text-white hover:bg-orange-700"
            >
              Request pilot access
            </Link>
          </section>

          <section>
            <h2 className="text-xl font-bold text-slate-950">
              Related resources
            </h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {entry.related.map((item) => (
                <li key={item.href + item.label}>
                  <Link
                    href={item.href}
                    className="block rounded-xl border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
                  >
                    {item.label} →
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </article>
      </main>

      <Footer />
    </div>
  );
}
