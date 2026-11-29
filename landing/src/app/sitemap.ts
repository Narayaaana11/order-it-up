import type { MetadataRoute } from "next";
import { getLandingUrl } from "@/lib/urls";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getLandingUrl();
  const routes = [
    "",
    "/request-access/",
    "/legal/terms/",
    "/legal/privacy/",
    "/legal/pilot-disclaimer/",
    "/legal/tax-reporting/",
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    changeFrequency: route === "" ? "weekly" : "yearly",
    priority: route === "" ? 1 : 0.4,
  }));
}
