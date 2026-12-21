import { unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import Handlebars from "handlebars";
import fs from "fs/promises";
import path from "path";
import { ArenaClient } from "@/lib/arena";
import { MOCK_SITE_DATA } from "@/lib/mock-data";
import {
  arenaChannelToSiteDataChannel,
  channelBlocksForTemplate,
  finderOpenUrl,
  finderThumbContain,
  finderThumbUrl,
  type TemplateBlock,
} from "@/lib/build";
import {
  extractChannelStylesCss,
  isReservedStylesCssTitle,
  resolveSiteCustomCss,
} from "@/lib/channel-styles";
import { fontFamilyCSS, googleFontsLinkTag } from "@/lib/fonts";
import { escapeCssForStyleTag, safeCssColor } from "@/lib/css-safety";
import { isKnownTemplateSlug } from "@/lib/templates-manifest";
import { userContentHtmlHeaders } from "@/lib/user-content-headers";
import { IMG_DIMS_CSS, registerImageHelpers } from "@/lib/template-image-helpers";
import { prisma } from "@/lib/db";
import { getRequestAuth } from "@/lib/request-auth";
import { CHANNEL_SLUG_RE, getOwnChannelPreview } from "@/lib/channel-preview";
import {
  getArenaTokenForTemplateExamples,
  TEMPLATE_EXAMPLES_CACHE_TAG,
} from "@/lib/template-example-token";
import { registerFeatureRequestHandlebarsHelpers } from "@/lib/feature-request-status";
import {
  enrichFeatureRequestSiteData,
  registerFeatureRequestRowHelpers,
} from "@/lib/feature-request-tags";

const MAX_PREVIEW_CUSTOM_CSS = 60_000;

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

// Register helpers (keep in sync with src/lib/build.ts)
Handlebars.registerHelper("eq", (a: unknown, b: unknown) => a === b);
Handlebars.registerHelper("gt", (a: unknown, b: unknown) => Number(a) > Number(b));
registerFeatureRequestHandlebarsHelpers(Handlebars);
registerFeatureRequestRowHelpers(Handlebars);
registerImageHelpers(Handlebars);
Handlebars.registerHelper("isReservedStylesCssTitle", (title: unknown) =>
  typeof title === "string" && isReservedStylesCssTitle(title)
);
Handlebars.registerHelper("formatDate", (dateStr: string) => {
  try {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
});
Handlebars.registerHelper("finderThumbUrl", function (this: TemplateBlock) {
  return finderThumbUrl(this);
});
Handlebars.registerHelper("finderOpenUrl", function (this: TemplateBlock) {
  return finderOpenUrl(this);
});
Handlebars.registerHelper("finderThumbContain", function (this: TemplateBlock) {
  return finderThumbContain(this);
});

/**
 * Example channel contents for public previews. Cached (15 min) so /templates and the
 * new-site picker don't paginate a whole Are.na channel on every iframe load, and so the
 * example token isn't spent per visitor.
 */
const getExampleChannelData = unstable_cache(
  async (channelSlug: string) => {
    const token = await getArenaTokenForTemplateExamples();
    if (!token) return null;
    const client = new ArenaClient(token);
    const [channel, blocks] = await Promise.all([
      client.getChannel(channelSlug),
      client.getAllChannelBlocks(channelSlug),
    ]);
    return { channel, blocks };
  },
  ["template-example-channel"],
  { revalidate: 900, tags: [TEMPLATE_EXAMPLES_CACHE_TAG] }
);

export type TemplatePreviewInput = {
  template: string;
  bg?: string | null;
  text?: string | null;
  accent?: string | null;
  border?: string | null;
  headingFont?: string | null;
  bodyFont?: string | null;
  siteId?: string | null;
  /**
   * Render the signed-in user's own channel (New site, before the site exists). Fetched with
   * their Are.na token, so it only shows channels they can see; ignored when signed out.
   */
  channelSlug?: string | null;
  /** Unsaved layout CSS (e.g. AI draft) — injected after channel/site CSS */
  previewCustomCss?: string | null;
};

async function buildPreviewResponse(
  request: NextRequest,
  {
    template,
    bg,
    text,
    accent,
    border,
    headingFont,
    bodyFont,
    siteId,
    channelSlug,
    previewCustomCss,
  }: TemplatePreviewInput
): Promise<NextResponse> {
  // Only render templates that exist on disk (no path traversal via `template`).
  if (!(await isKnownTemplateSlug(template))) {
    return NextResponse.json(
      { error: `Template "${template}" not found` },
      { status: 404 }
    );
  }
  // Theme values are interpolated into CSS — drop anything that isn't a plain color value.
  bg = safeCssColor(bg);
  text = safeCssColor(text);
  accent = safeCssColor(accent);
  border = safeCssColor(border);

  const templateDir = path.join(process.cwd(), "templates", template);

  try {
    const [templateSource, styleContent, blockPartialSource] =
      await Promise.all([
        fs.readFile(path.join(templateDir, "index.hbs"), "utf-8"),
        fs.readFile(path.join(templateDir, "style.css"), "utf-8").catch(
          () => ""
        ),
        fs.readFile(path.join(templateDir, "block.hbs"), "utf-8").catch(
          () => null
        ),
      ]);

    // Partials are passed per render (not Handlebars.registerPartial) so
    // concurrent previews of different templates can't swap block markup
    // while this request awaits DB / Are.na below.
    const partials: Record<string, HandlebarsTemplateDelegate> = {};
    if (blockPartialSource) {
      partials.block = Handlebars.compile(blockPartialSource);
    }

    const inlinedSource = templateSource.replace(
      /<link\s+rel="stylesheet"\s+href="style\.css"\s*\/?>/i,
      `<style>${styleContent}</style>`
    );

    const hasTheme = bg || text || accent || border || headingFont || bodyFont;
    let themeCSS = "";
    let fontLinks = "";

    if (hasTheme) {
      const fontValues = [headingFont, bodyFont].filter(Boolean) as string[];
      fontLinks = googleFontsLinkTag(fontValues);

      const headingCSS = headingFont ? fontFamilyCSS(headingFont) : null;
      const bodyCSS = bodyFont ? fontFamilyCSS(bodyFont) : null;

      themeCSS = `<style>
        :root {
          ${bg ? `--color-bg: ${bg}; --color-background: ${bg};` : ""}
          ${text ? `--color-text: ${text};` : ""}
          ${accent ? `--color-accent: ${accent};` : ""}
          ${border ? `--color-border: ${border};` : ""}
          ${headingCSS ? `--tg-font-heading: ${headingCSS};` : ""}
          ${bodyCSS ? `--tg-font-body: ${bodyCSS};` : ""}
          ${headingCSS ? `--font-heading: ${headingCSS};` : ""}
          ${bodyCSS ? `--font-body: ${bodyCSS};` : ""}
        }
        ${bg ? `body { background-color: ${bg} !important; }` : ""}
        ${text ? `body { color: ${text} !important; }` : ""}
        ${headingCSS ? `h1, h2, h3, h4, h5, h6 { font-family: ${headingCSS} !important; }` : ""}
        ${bodyCSS ? `body, p, span, li, td { font-family: ${bodyCSS} !important; }` : ""}
        ${accent ? `a { color: ${accent} !important; }` : ""}
        ${border ? `hr, .border, [class*="border"] { border-color: ${border} !important; }` : ""}
      </style>`;
    }

    let previewChannel = MOCK_SITE_DATA.channel;
    let previewBlocks = MOCK_SITE_DATA.blocks;
    let siteHead = "";
    let ownerCustomCss = "";
    let filledPreviewFromSite = false;

    if (siteId) {
      const auth = await getRequestAuth(request);
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: {
          id: true,
          channelTitle: true,
          channelSlug: true,
          customCss: true,
          userId: true,
          user: { select: { arenaToken: true } },
        },
      });
      if (site) {
        if (auth && site.userId === auth.userId) {
          try {
            const client = new ArenaClient(site.user.arenaToken);
            const [arenaChannel, arenaBlocks] = await Promise.all([
              client.getChannel(site.channelSlug),
              client.getAllChannelBlocks(site.channelSlug),
            ]);
            previewChannel = arenaChannelToSiteDataChannel(arenaChannel);
            previewBlocks = channelBlocksForTemplate(arenaBlocks);
            filledPreviewFromSite = true;
            const channelCss = extractChannelStylesCss(arenaBlocks);
            const effectiveCss = resolveSiteCustomCss(
              site.customCss,
              channelCss
            );
            if (effectiveCss) {
              ownerCustomCss = `<style id="tiny-garden-site-css">\n${escapeCssForStyleTag(effectiveCss)}\n</style>`;
            }
          } catch {
            /* mock channel/blocks; preview still works */
          }
        }
      }
      if (site && auth && site.userId === auth.userId) {
        const origin = request.nextUrl.origin;
        const iconUrl = new URL(`/api/sites/${site.id}/icon`, origin).href;
        const pageUrl = request.nextUrl.toString();
        const title = escapeHtmlAttr(site.channelTitle);
        const desc = escapeHtmlAttr(`${site.channelTitle} — a tiny.garden site`);
        siteHead = `
<link rel="icon" type="image/svg+xml" href="${escapeHtmlAttr(iconUrl)}" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${desc}" />
<meta property="og:image" content="${escapeHtmlAttr(iconUrl)}" />
<meta property="og:url" content="${escapeHtmlAttr(pageUrl)}" />
<meta property="og:type" content="website" />
<meta name="twitter:card" content="summary" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${desc}" />
<meta name="twitter:image" content="${escapeHtmlAttr(iconUrl)}" />
`;
      }
    }

    if (!filledPreviewFromSite && channelSlug && CHANNEL_SLUG_RE.test(channelSlug)) {
      const auth = await getRequestAuth(request);
      if (auth?.arenaToken) {
        try {
          const own = await getOwnChannelPreview(auth.userId, auth.arenaToken, channelSlug);
          previewChannel = arenaChannelToSiteDataChannel(own.channel);
          previewBlocks = channelBlocksForTemplate(own.blocks);
          filledPreviewFromSite = true;
          const channelCss = extractChannelStylesCss(own.blocks);
          const effectiveCss = resolveSiteCustomCss(null, channelCss);
          if (effectiveCss) {
            ownerCustomCss = `<style id="tiny-garden-site-css">\n${escapeCssForStyleTag(effectiveCss)}\n</style>`;
          }
        } catch (err) {
          // Channel unavailable (private, deleted, rate limited): fall back to the example.
          console.warn(`[templates/preview] channel preview for "${channelSlug}" failed:`, err);
        }
      }
    }

    if (!filledPreviewFromSite) {
      const exampleRow = await prisma.templateExampleChannel.findUnique({
        where: { templateSlug: template },
      });
      if (exampleRow?.channelSlug) {
        try {
          const example = await getExampleChannelData(exampleRow.channelSlug);
          if (!example) throw new Error("no example token");
          const { channel: arenaChannel, blocks: arenaBlocks } = example;
          previewChannel = arenaChannelToSiteDataChannel(arenaChannel);
          previewBlocks = channelBlocksForTemplate(arenaBlocks);
          const channelCss = extractChannelStylesCss(arenaBlocks);
          const effectiveCss = resolveSiteCustomCss(null, channelCss);
          if (effectiveCss) {
            ownerCustomCss = `<style id="tiny-garden-site-css">\n${escapeCssForStyleTag(effectiveCss)}\n</style>`;
          }
        } catch {
          /* keep mock */
        }
      }
    }

    let previewInlineCss = "";
    if (previewCustomCss?.trim()) {
      const raw =
        previewCustomCss.length > MAX_PREVIEW_CUSTOM_CSS
          ? previewCustomCss.slice(0, MAX_PREVIEW_CUSTOM_CSS)
          : previewCustomCss;
      const safe = escapeCssForStyleTag(raw);
      previewInlineCss = `<style id="tiny-garden-preview-custom">\n${safe}\n</style>`;
    }

    const compiledTemplate = Handlebars.compile(inlinedSource);
    const siteData = enrichFeatureRequestSiteData({
      channel: previewChannel,
      blocks: previewBlocks,
      site: { ...MOCK_SITE_DATA.site, template },
    });
    let html = compiledTemplate(
      { ...siteData, styles: styleContent },
      { partials }
    );

    const injection =
      IMG_DIMS_CSS + fontLinks + themeCSS + siteHead + ownerCustomCss + previewInlineCss;
    if (injection) {
      if (html.includes("</head>")) {
        html = html.replace("</head>", `${injection}</head>`);
      } else {
        html = injection + html;
      }
    }

    return new NextResponse(html, {
      headers: userContentHtmlHeaders({
        "Content-Type": "text/html; charset=utf-8",
        // Plain example previews are the same for everyone → CDN-cacheable. Anything
        // personalised (site data, theme params, draft CSS) stays private.
        "Cache-Control":
          !siteId && !channelSlug && !hasTheme && !previewCustomCss && (request.method === "GET" || request.method === "HEAD")
            ? "public, max-age=300, s-maxage=900, stale-while-revalidate=86400"
            : "private, no-store",
      }),
    });
  } catch (err) {
    // Render errors used to be swallowed here and reported as "not found".
    console.error(`[templates/preview] failed to render "${template}":`, err);
    return NextResponse.json(
      { error: `Template "${template}" not found` },
      { status: 404 }
    );
  }
}

export async function GET(request: NextRequest) {
  const template = request.nextUrl.searchParams.get("template");
  if (!template) {
    return NextResponse.json(
      { error: "Missing ?template= param" },
      { status: 400 }
    );
  }

  return buildPreviewResponse(request, {
    template,
    bg: request.nextUrl.searchParams.get("bg"),
    text: request.nextUrl.searchParams.get("text"),
    accent: request.nextUrl.searchParams.get("accent"),
    border: request.nextUrl.searchParams.get("border"),
    headingFont: request.nextUrl.searchParams.get("headingFont"),
    bodyFont: request.nextUrl.searchParams.get("bodyFont"),
    siteId: request.nextUrl.searchParams.get("siteId"),
    channelSlug: request.nextUrl.searchParams.get("channel"),
    previewCustomCss: null,
  });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const o = body as Record<string, unknown>;
  const template = typeof o.template === "string" ? o.template.trim() : "";
  if (!template) {
    return NextResponse.json({ error: "Missing template" }, { status: 400 });
  }

  const str = (v: unknown) => (typeof v === "string" ? v : undefined);

  const previewCustomCss =
    typeof o.customCss === "string" ? o.customCss : null;

  return buildPreviewResponse(request, {
    template,
    bg: str(o.bg),
    text: str(o.text),
    accent: str(o.accent),
    border: str(o.border),
    headingFont: str(o.headingFont),
    bodyFont: str(o.bodyFont),
    siteId: str(o.siteId) ?? null,
    channelSlug: str(o.channelSlug) ?? null,
    previewCustomCss,
  });
}
