import type { MetadataRoute } from "next";
import { getLandingUrl } from "@/lib/urls";
import { SOLUTIONS, GUIDES } from "@/lib/seo-content";
export const dynamic = "force-static";
const LAST_REVIEWED = new Date("2026-12-17T00:00:00.000Z");
export default function sitemap(): MetadataRoute.Sitemap {
 const base = getLandingUrl();
 const fixed: MetadataRoute.Sitemap = [
  { url: base + "/", lastModified: LAST_REVIEWED, changeFrequency: "weekly", priority: 1 },
  { url: base + "/request-access/", lastModified: LAST_REVIEWED, changeFrequency: "monthly", priority: 0.8 },
  { url: base + "/solutions/", lastModified: LAST_REVIEWED, changeFrequency: "monthly", priority: 0.8 },
  { url: base + "/guides/", lastModified: LAST_REVIEWED, changeFrequency: "monthly", priority: 0.8 },
  { url: base + "/legal/terms/", lastModified: LAST_REVIEWED, changeFrequency: "yearly", priority: 0.2 },
  { url: base + "/legal/privacy/", lastModified: LAST_REVIEWED, changeFrequency: "yearly", priority: 0.2 },
  { url: base + "/legal/pilot-disclaimer/", lastModified: LAST_REVIEWED, changeFrequency: "yearly", priority: 0.2 },
  { url: base + "/legal/tax-reporting/", lastModified: LAST_REVIEWED, changeFrequency: "yearly", priority: 0.2 }
 ];
 const solutions: MetadataRoute.Sitemap = Object.keys(SOLUTIONS).map((slug) => ({ url: base + "/solutions/" + slug + "/", lastModified: LAST_REVIEWED, changeFrequency: "monthly", priority: 0.85 }));
 const guides: MetadataRoute.Sitemap = Object.keys(GUIDES).map((slug) => ({ url: base + "/guides/" + slug + "/", lastModified: LAST_REVIEWED, changeFrequency: "monthly", priority: 0.75 }));
 return [...fixed, ...solutions, ...guides];
}