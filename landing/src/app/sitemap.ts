import type { MetadataRoute } from "next";
import { getLandingUrl } from "@/lib/urls";
import { GUIDES, SOLUTIONS } from "@/lib/seo-content";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getLandingUrl();
  const lastModified = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    {
      url: `${baseUrl}/request-access/`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/solutions/`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/guides/`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/legal/terms/`,
      lastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal/privacy/`,
      lastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal/pilot-disclaimer/`,
      lastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal/tax-reporting/`,
      lastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  const solutionRoutes: MetadataRoute.Sitemap = Object.keys(SOLUTIONS).map((slug) => ({
    url: `${baseUrl}/solutions/${slug}/`,
    lastModified,
    changeFrequency: "monthly",
    priority: 0.85,
  }));

  const guideRoutes: MetadataRoute.Sitemap = Object.keys(GUIDES).map((slug) => ({
    url: `${baseUrl}/guides/${slug}/`,
    lastModified,
    changeFrequency: "monthly",
    priority: 0.75,
  }));

  return [...staticRoutes, ...solutionRoutes, ...guideRoutes];
}
