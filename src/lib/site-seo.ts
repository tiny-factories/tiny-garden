import Handlebars from "handlebars";
import type { SiteData, TemplateBlock } from "./build-core";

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
  /** Are.na channel page (the site's source), when the owner slug is known. */
  channelUrl: string;
  author: { name: string; url: string };
  template: string;
  updatedAt: string;
  blocks: TemplateBlock[];
}

/** Public Are.na URL for a channel, or "" when the owner slug is unknown. */
export function arenaChannelUrl(channel: SiteData["channel"]): string {
  return channel.user.slug && channel.slug
    ? `https://www.are.na/${encodeURIComponent(channel.user.slug)}/${encodeURIComponent(channel.slug)}`
    : "";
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
    channelUrl: arenaChannelUrl(siteData.channel),
    author: {
      name: siteData.channel.user.name || siteData.channel.user.slug,
      url: siteData.channel.user.slug
        ? `https://www.are.na/${encodeURIComponent(siteData.channel.user.slug)}`
        : "",
    },
    template: siteData.site.template,
    updatedAt: siteData.channel.updated_at,
    blocks: siteData.blocks,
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
    ctx.channelUrl ? `<link rel="alternate" type="text/html" title="Are.na channel" href="${esc(ctx.channelUrl)}">` : "",
    `<meta name="generator" content="tiny.garden">`,
    jsonLdScript(siteJsonLd(ctx, { title, description, image }, page)),
  ];
  return tags.filter(Boolean).join("\n") + "\n";
}

function jsonLdScript(data: Record<string, unknown>): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

const BLOG_TEMPLATES = new Set(["blog", "feed", "timeline"]);
const GALLERY_TEMPLATES = new Set(["portfolio", "gallery", "photography"]);
const ARTICLE_TEMPLATES = new Set(["case-study", "document"]);
const LD_LIST_LIMIT = 30;

/** Per-template schema.org graph. Always credits the Are.na author and the source channel. */
export function siteJsonLd(
  ctx: SiteSeoContext,
  meta: { title: string; description: string; image: string },
  page?: TemplateBlock
): Record<string, unknown> {
  const author = ctx.author.name
    ? { "@type": "Person", name: ctx.author.name, ...(ctx.author.url ? { url: ctx.author.url, sameAs: [ctx.author.url] } : {}) }
    : undefined;
  const base = {
    name: meta.title,
    description: meta.description,
    ...(author ? { author } : {}),
    ...(ctx.channelUrl ? { isBasedOn: ctx.channelUrl } : {}),
    ...(ctx.updatedAt ? { dateModified: ctx.updatedAt } : {}),
  };

  if (page) {
    return {
      "@context": "https://schema.org",
      "@type": page.type === "text" ? "Article" : "CreativeWork",
      ...base,
      headline: meta.title,
      image: meta.image,
      ...(page.created_at ? { datePublished: page.created_at } : {}),
      isBasedOn: page.arena_url,
      isPartOf: { "@type": "WebSite", name: ctx.channelTitle },
    };
  }

  const blocks = ctx.blocks.slice(0, LD_LIST_LIMIT);
  if (BLOG_TEMPLATES.has(ctx.template)) {
    return {
      "@context": "https://schema.org",
      "@type": "Blog",
      ...base,
      blogPost: blocks
        .filter((b) => b.type === "text" || b.title)
        .map((b) => ({
          "@type": "BlogPosting",
          headline: plainText(b.title, 110) || plainText(b.description || b.content, 110) || "Untitled",
          ...(b.created_at ? { datePublished: b.created_at } : {}),
          url: b.arena_url,
          ...(author ? { author } : {}),
        })),
    };
  }
  if (GALLERY_TEMPLATES.has(ctx.template)) {
    return {
      "@context": "https://schema.org",
      "@type": "ImageGallery",
      ...base,
      image: blocks
        .filter((b) => b.image?.display)
        .map((b) => ({
          "@type": "ImageObject",
          contentUrl: b.image!.display,
          ...(b.alt ? { name: b.alt } : {}),
          ...(b.image!.width && b.image!.height ? { width: b.image!.width, height: b.image!.height } : {}),
        })),
    };
  }
  if (ARTICLE_TEMPLATES.has(ctx.template)) {
    return { "@context": "https://schema.org", "@type": "Article", ...base, headline: meta.title, image: meta.image };
  }
  if (ctx.template === "course") {
    return {
      "@context": "https://schema.org",
      "@type": "Course",
      ...base,
      ...(author ? { provider: author } : {}),
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    ...base,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: ctx.blocks.length,
      itemListElement: blocks.map((b, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: plainText(b.title, 110) || plainText(b.description || b.content, 110) || `Block ${b.id}`,
        url: b.link?.url && /^https?:\/\//i.test(b.link.url) ? b.link.url : b.arena_url,
      })),
    },
  };
}

/** https://llmstxt.org for a generated site. Site URLs use SITE_BASE_PLACEHOLDER (filled at serve time). */
export function buildSiteLlmsTxt(ctx: SiteSeoContext, opts: { blockPages: boolean; limit?: number }): string {
  const lines = ctx.blocks.slice(0, opts.limit ?? 500).map((b) => {
    const name = plainText(b.title, 120) || plainText(b.description || b.content, 80) || `Block ${b.id}`;
    const external = [b.link?.url, b.source_url].find((u) => u && /^https?:\/\//i.test(u));
    const url = opts.blockPages ? `${SITE_BASE_PLACEHOLDER}/block-${b.id}.html` : external || b.arena_url;
    const desc = plainText(b.description || (b.title ? b.content : ""), 200);
    return `- [${name.replace(/[[\]]/g, "")}](${url})${desc ? `: ${desc}` : ""}`;
  });
  const about = [
    ctx.author.name ? `Made by ${ctx.author.name}${ctx.author.url ? ` (${ctx.author.url})` : ""}.` : "",
    ctx.channelUrl ? `Source: the Are.na channel ${ctx.channelUrl}.` : "",
    "Published with tiny.garden (https://tiny.garden).",
  ]
    .filter(Boolean)
    .join(" ");
  return `# ${ctx.channelTitle}

${ctx.channelDescription ? `> ${ctx.channelDescription}\n\n` : ""}${about}

## Contents

${lines.join("\n")}

## Optional

- [RSS feed](${SITE_BASE_PLACEHOLDER}/feed.xml)
- [Sitemap](${SITE_BASE_PLACEHOLDER}/sitemap.xml)
`;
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

/** Crawlers that collect training data (not search or answer bots). */
export const AI_TRAINING_CRAWLERS = [
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
  "Google-Extended",
  "Applebot-Extended",
  "Meta-ExternalAgent",
  "Bytespider",
];

/** robots.txt for a generated site, honouring the owner's indexing settings. */
export function siteRobotsTxt(
  origin: string,
  opts: { noindex?: boolean; allowAiTraining?: boolean } = {}
): string {
  if (opts.noindex) return "User-agent: *\nDisallow: /\n";
  const training =
    opts.allowAiTraining === false
      ? AI_TRAINING_CRAWLERS.map((ua) => `User-agent: ${ua}\nDisallow: /\n`).join("\n") + "\n"
      : "";
  return `${training}User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}

/** Accepts simple BCP 47 tags like "en", "pt-BR", "zh-Hant". */
export function normalizeLangTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,2}$/.test(v) ? v : null;
}

/** Set `<html lang>` on a generated page (templates hard-code "en"). */
export function applyHtmlLang(html: string, lang: string): string {
  if (/<html\b[^>]*\blang=/i.test(html)) {
    return html.replace(/(<html\b[^>]*\blang=)(["'])[^"']*\2/i, `$1"${lang}"`);
  }
  return html.replace(/<html\b/i, `<html lang="${lang}"`);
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
