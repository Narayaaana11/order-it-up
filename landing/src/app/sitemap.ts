import type { MetadataRoute } from "next";
import { getLandingUrl } from "@/lib/urls";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getLandingUrl();
  const lastModified = new Date();
  const routes: Array<{
    path: string;
    changeFrequency: "weekly" | "monthly" | "yearly";
    priority: number;
  }> = [
    { path: "/", changeFrequency: "weekly", priority: 1 },
    { path: "/request-access/", changeFrequency: "monthly", priority: 0.7 },
    { path: "/legal/terms/", changeFrequency: "yearly", priority: 0.3 },
    { path: "/legal/privacy/", changeFrequency: "yearly", priority: 0.3 },
    { path: "/legal/pilot-disclaimer/", changeFrequency: "yearly", priority: 0.3 },
    { path: "/legal/tax-reporting/", changeFrequency: "yearly", priority: 0.3 },
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
