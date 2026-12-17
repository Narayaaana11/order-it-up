import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SeoContentPage from "@/components/SeoContentPage";
import { GUIDES } from "@/lib/seo-content";
type Props = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() { return Object.keys(GUIDES).map((slug) => ({ slug })); }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
 const { slug } = await params; const entry = GUIDES[slug]; if (!entry) return {};
 return { title: entry.metaTitle, description: entry.description, alternates: { canonical: "/guides/" + slug + "/" },
  openGraph: { title: entry.metaTitle, description: entry.description, type: "article", siteName: "Order It Up", locale: "en_IN", images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Order It Up restaurant POS guide" }] },
  twitter: { card: "summary_large_image", title: entry.metaTitle, description: entry.description, images: ["/og-image.png"] } };
}
export default async function GuidePage({ params }: Props) {
 const { slug } = await params; const entry = GUIDES[slug]; if (!entry) notFound();
 return <SeoContentPage entry={entry} sectionLabel="Guides" basePath="/guides/" />;
}