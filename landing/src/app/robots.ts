import type { MetadataRoute } from "next";
import { getLandingUrl } from "@/lib/urls";

export const dynamic = "force-static";

const PRIVATE_OR_NON_SEARCH_ROUTES = [
  "/dashboard/",
  "/pilot-invitation/",
  "/cloud-pos/",
  "/api/",
];

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getLandingUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: PRIVATE_OR_NON_SEARCH_ROUTES,
      },
      {
        userAgent: [
          "Googlebot",
          "Bingbot",
          "GPTBot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "ClaudeBot",
          "PerplexityBot",
          "Google-Extended",
          "Applebot-Extended",
        ],
        allow: "/",
        disallow: PRIVATE_OR_NON_SEARCH_ROUTES,
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
