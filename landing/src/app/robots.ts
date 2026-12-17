import type { MetadataRoute } from "next";
import { getLandingUrl } from "@/lib/urls";

export const dynamic = "force-static";

const DISALLOWED_PATHS = ["/dashboard/", "/pilot-invitation/", "/cloud-pos/"];

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getLandingUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: DISALLOWED_PATHS,
      },
      {
        userAgent: [
          "GPTBot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "ClaudeBot",
          "PerplexityBot",
          "Google-Extended",
          "Applebot-Extended",
        ],
        allow: "/",
        disallow: DISALLOWED_PATHS,
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
