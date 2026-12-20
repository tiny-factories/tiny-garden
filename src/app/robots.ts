import type { MetadataRoute } from "next";
import { APP_URL } from "@/lib/seo";

/** Private app surfaces: never useful to search engines or AI crawlers. */
const PRIVATE = ["/sites", "/site/", "/account", "/admin", "/login", "/api/"];

/**
 * AI crawlers get the same policy as search bots: the marketing pages and docs are public and
 * meant to be cited; the app and API are not. (Training vs. answer bots are listed explicitly so
 * the policy is a deliberate choice, and easy to change per bot.)
 */
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: ["/", "/api/og"], disallow: PRIVATE },
      { userAgent: AI_CRAWLERS, allow: ["/", "/llms.txt", "/llms-full.txt"], disallow: PRIVATE },
    ],
    sitemap: `${APP_URL}/sitemap.xml`,
    host: APP_URL,
  };
}
