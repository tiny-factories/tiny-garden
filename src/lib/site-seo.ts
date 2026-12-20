import Handlebars from "handlebars";
import type { SiteData, TemplateBlock } from "@/lib/build";

/** Placeholder written into build artifacts (feed.xml) and replaced with the live origin at serve time. */
export const SITE_BASE_PLACEHOLDER = "__TINY_GARDEN_SITE_BASE__";

const esc = (s: string) => Handlebars.escapeExpression(s);

/** HTML/markdown → single-line plain text, truncated on a word boundary. */
export function plainText(input: string | null | undefined, max = 160): string {
  if (!input) return "";
  const text = input
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[*_`#>]+/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export interface SiteSeoContext {
  channelTitle: string;
  channelDescription: string;
  /** First image in the channel (pre-rewrite Are.na URL — rewriteUrls maps it to the asset proxy). */
  firstImage: string;
  appUrl: string;
}

export function siteSeoContext(siteData: SiteData, appUrl: string): SiteSeoContext {
  const firstImage =
    siteData.blocks.find((b) => b.image?.display)?.image?.display ||
    siteData.blocks.find((b) => b.attachment?.preview_image_url)?.attachment?.preview_image_url ||
    "";
  return {
    channelTitle: siteData.channel.title,
    channelDescription: plainText(siteData.channel.description),
    firstImage,
    appUrl: appUrl.replace(/\/$/, ""),
  };
}

/**
 * `<head>` tags for a generated page: description, Open Graph, Twitter card, RSS alternate.
 * Canonical is sent as an HTTP `Link` header by the serve routes (it depends on whether a
 * custom domain is verified *now*, not at build time).
 */
export function siteSeoHead(ctx: SiteSeoContext, page?: TemplateBlock): string {
  const title = (page?.title && plainText(page.title, 120)) || ctx.channelTitle;
  const description =
    (page && plainText(page.description || page.content)) ||
    ctx.channelDescription ||
    `${ctx.channelTitle}, made with tiny.garden from an Are.na channel.`;
  const image =
    page?.image?.display ||
    page?.attachment?.preview_image_url ||
    ctx.firstImage ||
    `${ctx.appUrl}/api/og?${new URLSearchParams({ title: ctx.channelTitle, description }).toString()}`;

  const tags = [
    `<meta name="description" content="${esc(description)}">`,
    `<meta property="og:type" content="${page ? "article" : "website"}">`,
    `<meta property="og:site_name" content="${esc(ctx.channelTitle)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    `<link rel="alternate" type="application/rss+xml" title="${esc(ctx.channelTitle)}" href="/feed.xml">`,
    `<meta name="generator" content="tiny.garden">`,
  ];
  return tags.join("\n") + "\n";
}

const xmlEsc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

/** RSS 2.0 feed of the newest blocks. Site URLs use SITE_BASE_PLACEHOLDER (filled at serve time). */
export function buildSiteFeed(
  siteData: SiteData,
  opts: { blockPages: boolean; limit?: number }
): string {
  const base = SITE_BASE_PLACEHOLDER;
  const items = [...siteData.blocks]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, opts.limit ?? 50)
    .map((b) => {
      const external = [b.link?.url, b.source_url].find((u) => u && /^https?:\/\//i.test(u));
      const link = opts.blockPages ? `${base}/block-${b.id}.html` : external || b.arena_url;
      const title = plainText(b.title, 200) || plainText(b.description || b.content, 80) || "Untitled";
      const description = plainText(b.description || b.content, 500);
      const date = new Date(b.created_at);
      return [
        "    <item>",
        `      <title>${xmlEsc(title)}</title>`,
        `      <link>${xmlEsc(link)}</link>`,
        `      <guid isPermaLink="false">arena-block-${b.id}</guid>`,
        Number.isNaN(date.getTime()) ? "" : `      <pubDate>${date.toUTCString()}</pubDate>`,
        description ? `      <description>${xmlEsc(description)}</description>` : "",
        "    </item>",
      ]
        .filter(Boolean)
        .join("\n");
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEsc(siteData.channel.title)}</title>
    <link>${base}/</link>
    <atom:link href="${base}/feed.xml" rel="self" type="application/rss+xml"/>
    <description>${xmlEsc(plainText(siteData.channel.description, 500) || siteData.channel.title)}</description>
    <generator>tiny.garden</generator>
    <lastBuildDate>${new Date(siteData.site.built_at).toUTCString()}</lastBuildDate>
${items.join("\n")}
  </channel>
</rss>
`;
}

/** robots.txt for a generated site. */
export function siteRobotsTxt(origin: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}

/** sitemap.xml for a generated site: home + any static block pages linked from it. */
export function siteSitemapXml(origin: string, indexHtml: string, lastmod?: Date | null): string {
  const pages = new Set<string>(["/"]);
  for (const m of indexHtml.matchAll(/href=["'](?:\.?\/)?(block-\d+\.html)["']/g)) {
    pages.add(`/${m[1]}`);
  }
  const mod = lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : "";
  const urls = [...pages]
    .map((p) => `  <url><loc>${xmlEsc(origin + p)}</loc>${mod}</url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}
