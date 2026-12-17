import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SeoContentPage from "@/components/SeoContentPage";
import { SOLUTIONS } from "@/lib/seo-content";
import { buildOpenGraph } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(SOLUTIONS).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const entry = SOLUTIONS[slug];
  if (!entry) return {};

  const path = `/solutions/${slug}/`;
  return {
    title: entry.metaTitle,
    description: entry.description,
    alternates: { canonical: path },
    openGraph: buildOpenGraph({
      title: entry.metaTitle,
      description: entry.description,
      path,
      type: "article",
    }),
    twitter: {
      card: "summary_large_image",
      title: entry.metaTitle,
      description: entry.description,
      images: ["/og-image.png"],
    },
  };
}

export default async function SolutionPage({ params }: Props) {
  const { slug } = await params;
  const entry = SOLUTIONS[slug];
  if (!entry) notFound();

  return (
    <SeoContentPage
      entry={entry}
      sectionLabel="Solutions"
      basePath="/solutions/"
    />
  );
}
