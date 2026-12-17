import Link from "next/link";
import { SOLUTIONS, GUIDES } from "@/lib/seo-content";

export default function SearchResources() {
  return (
    <section
      aria-labelledby="search-resources-heading"
      className="border-t border-slate-200 bg-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-orange-700">
            Explore and learn
          </p>
          <h2
            id="search-resources-heading"
            className="mt-3 text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl"
          >
            Restaurant POS solutions and practical guides
          </h2>
          <p className="mt-4 text-base leading-7 text-slate-600">
            Explore how billing, offline operation, thermal printing, and kitchen
            screens fit together. Our guides help restaurant owners evaluate POS
            workflows before a purchase.
          </p>
        </div>

        <div className="mt-9 grid gap-8 lg:grid-cols-2">
          <div>
            <h3 className="text-lg font-bold text-slate-950">Solutions</h3>
            <ul className="mt-4 space-y-3">
              {Object.values(SOLUTIONS).map((entry) => (
                <li key={entry.slug}>
                  <Link
                    href={`/solutions/${entry.slug}/`}
                    className="block rounded-xl border border-slate-200 p-4 text-sm font-semibold text-slate-800 hover:border-orange-300 hover:text-orange-700"
                  >
                    {entry.title} →
                    <p className="mt-1 font-normal leading-6 text-slate-600">
                      {entry.description}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            <Link
              href="/solutions/"
              className="mt-4 inline-flex text-sm font-bold text-orange-700 hover:text-orange-800"
            >
              Explore all solutions →
            </Link>
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-950">Guides</h3>
            <ul className="mt-4 space-y-3">
              {Object.values(GUIDES).map((entry) => (
                <li key={entry.slug}>
                  <Link
                    href={`/guides/${entry.slug}/`}
                    className="block rounded-xl border border-slate-200 p-4 text-sm font-semibold text-slate-800 hover:border-orange-300 hover:text-orange-700"
                  >
                    {entry.title} →
                    <p className="mt-1 font-normal leading-6 text-slate-600">
                      {entry.description}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            <Link
              href="/guides/"
              className="mt-4 inline-flex text-sm font-bold text-orange-700 hover:text-orange-800"
            >
              Visit the knowledge centre →
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
