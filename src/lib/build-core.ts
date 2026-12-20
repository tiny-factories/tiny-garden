import Handlebars from "handlebars";
import { escapeCssForStyleTag, safeCssColor } from "./css-safety";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { ArenaBlock, ArenaChannel, arenaPlainText } from "./arena";
import {
  type AttachmentKind,
  classifyAttachment,
  getAttachmentKindLabel,
  getFileExtension,
  pickFirstNonEmpty,
} from "./attachment-kind";
import {
  filterOutChannelStylesBlocks,
  isReservedStylesCssTitle,
} from "./channel-styles";
import { fontFamilyCSS, googleFontsLinkTag } from "./fonts";
import { generatePlantSVG, generatePlantDataURI, seedFromSubdomain } from "./garden-icon";
import { registerFeatureRequestHandlebarsHelpers } from "./feature-request-status";
import { IMG_DIMS_CSS, registerImageHelpers } from "./template-image-helpers";
import {
  arenaChannelUrl,
  buildSiteFeed,
  buildSiteLlmsTxt,
  applyHtmlLang,
  plainText,
  siteSeoContext,
  siteSeoHead,
  type SiteSeoContext,
} from "./site-seo";
import {
  enrichFeatureRequestSiteData,
  registerFeatureRequestRowHelpers,
} from "./feature-request-tags";

/**
 * Pure static-site generation core: channel data in → file map out.
 * No imports of prisma, @vercel/blob, or providers/ — usable by the hosted
 * build wrapper (src/lib/build.ts) and the self-hosted CLI export alike.
 */

/** Map of original URL → replacement URL used when rewriting generated HTML. */
export type AssetMap = Map<string, string>;

export interface SiteData {
  channel: {
    title: string;
    slug: string;
    description: string;
    user: {
      name: string;
      slug: string;
      avatar_url: string;
    };
    created_at: string;
    updated_at: string;
    length: number;
  };
  blocks: TemplateBlock[];
  site: {
    subdomain: string;
    url: string;
    template: string;
    custom_css: string;
    built_at: string;
  };
  /** Feature Requests template: recurring `[bracket]` tags for filter chips. */
  feature_request_registry?: {
    filterTags: Array<{ slug: string; label: string; count: number }>;
  };
}

/** Maps Are.na API channel JSON to template `channel` root — used by builds and template previews. */
export function arenaChannelToSiteDataChannel(
  channel: ArenaChannel
): SiteData["channel"] {
  return {
    title: channel.title,
    slug: channel.slug,
    description: arenaPlainText(channel.description),
    user: {
      name:
        channel.owner?.name ||
        channel.owner?.full_name ||
        channel.owner?.username ||
        channel.user?.full_name ||
        "",
      slug: channel.owner?.slug || channel.user?.slug || "",
      avatar_url:
        channel.owner?.avatar ||
        channel.owner?.avatar_image?.display ||
        channel.user?.avatar_image?.display ||
        "",
    },
    created_at: channel.created_at,
    updated_at: channel.updated_at,
    length: channel.length || channel.counts?.contents || 0,
  };
}

export interface TemplateBlock {
  // Are.na block ids are numbers; folder providers (Dropbox/Drive) use string ids.
  id: number | string;
  type: "image" | "text" | "link" | "media" | "attachment";
  title: string;
  description: string;
  /** Plain-text alt for images: title → description → "" (decorative). */
  alt: string;
  created_at: string;
  updated_at: string;
  position: number;
  image?: {
    original: string;
    large: string;
    square: string;
    display: string;
    /** From Are.na when available — used for photography bento layout by aspect ratio. */
    width?: number;
    height?: number;
  };
  content?: string;
  link?: {
    url: string;
    title: string;
    description: string;
    thumbnail: string;
    provider: string;
  };
  embed?: {
    url: string;
    html: string;
    provider: string;
  };
  attachment?: {
    url: string;
    file_name: string;
    file_size: number;
    content_type: string;
    extension: string;
    kind: AttachmentKind;
    kind_label: string;
    type_label: string;
    display_name: string;
    alt_text: string;
    preview_url: string;
    preview_image_url: string;
    preview_image: string;
    preview_video_url: string;
    has_visual_preview: boolean;
    is_image: boolean;
    is_gif: boolean;
    is_video: boolean;
    is_pdf: boolean;
    is_model: boolean;
    is_audio: boolean;
    is_text: boolean;
    is_archive: boolean;
  };
  source_url: string | null;
  comment_count: number;
  arena_url: string;
  /** Feature Requests template: filled at build from `[tag]` patterns. */
  feature_request?: {
    tagSlugs: string[];
    categoryLabel: string;
  };
}

function coercePositiveInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  if (typeof value === "string") {
    const n = parseInt(value, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

/** Read width/height from Are.na v3 image object and block (original pixels when present). */
function extractImagePixelDimensions(
  img: Record<string, unknown>,
  block: ArenaBlock
): { width?: number; height?: number } {
  let width = coercePositiveInt(img.width);
  let height = coercePositiveInt(img.height);

  const tryNested = (key: string) => {
    const sub = img[key];
    if (sub && typeof sub === "object") {
      const o = sub as Record<string, unknown>;
      if (!width) width = coercePositiveInt(o.width);
      if (!height) height = coercePositiveInt(o.height);
    }
  };
  for (const k of ["original", "large", "medium", "display", "square"]) {
    tryNested(k);
  }

  const br = block as unknown as Record<string, unknown>;
  if (!width) width = coercePositiveInt(br.width);
  if (!height) height = coercePositiveInt(br.height);

  return { width, height };
}

function normalizeBlock(block: ArenaBlock): TemplateBlock {
  const typeMap: Record<string, TemplateBlock["type"]> = {
    Image: "image",
    Text: "text",
    Link: "link",
    Media: "media",
    Attachment: "attachment",
    Embed: "media",
    // v3 lowercase variants
    image: "image",
    text: "text",
    link: "link",
    media: "media",
    embed: "media",
    attachment: "attachment",
  };

  // v3 uses "type", v2 uses "class"
  const rawType = block.class || block.type || "";

  const normalized: TemplateBlock = {
    id: block.id,
    type: typeMap[rawType] || (block.image ? "image" : "text"),
    title: block.title || "",
    description: arenaPlainText(block.description),
    alt: plainText(block.title, 200) || plainText(arenaPlainText(block.description), 200),
    created_at: block.created_at,
    updated_at: block.updated_at,
    position: block.position,
    source_url: null,
    comment_count: block.comment_count || 0,
    arena_url: `https://www.are.na/block/${block.id}`,
  };

  if (block.image) {
    const img = block.image as Record<string, unknown>;
    // v3: image.src for original, image.large.src for sizes
    // v2: image.original.url, image.large.url
    const getSrc = (val: unknown): string => {
      if (!val) return "";
      if (typeof val === "string") return val;
      if (typeof val === "object" && val !== null) {
        const obj = val as Record<string, unknown>;
        if (typeof obj.src === "string") return obj.src;
        if (typeof obj.url === "string") return obj.url;
      }
      return "";
    };
    const original = typeof img.src === "string" ? img.src : getSrc(img.original);
    const large = getSrc(img.large) || original;
    const square = getSrc(img.square) || getSrc(img.medium) || original;
    const display = getSrc(img.medium) || large || original;

    const dims = extractImagePixelDimensions(img, block);
    normalized.image = { original, large, square, display };
    if (dims.width && dims.height) {
      normalized.image.width = dims.width;
      normalized.image.height = dims.height;
    }
    normalized.source_url = original || display;
  }

  // v2 sends strings; v3 sends MarkdownContent objects ({ html, markdown, plain }).
  // Never String() an object here: that rendered "[object Object]" on live sites.
  const richToHtml = (value: unknown): string => {
    if (typeof value === "string") return value;
    if (value && typeof value === "object") {
      const o = value as Record<string, unknown>;
      for (const k of ["html", "text", "plain", "markdown"]) {
        if (typeof o[k] === "string" && o[k]) return o[k] as string;
      }
    }
    return "";
  };
  const content = richToHtml(block.content_html) || richToHtml(block.content);
  if (content) normalized.content = content;

  if (block.source) {
    normalized.link = {
      url: block.source.url,
      title: block.source.title || block.title || "",
      description: block.source.description || "",
      thumbnail: normalized.image?.display || "",
      provider: block.source.provider?.name || "",
    };
    normalized.source_url = block.source.url;
  }

  if (block.embed) {
    normalized.embed = {
      url: block.embed.url,
      html: block.embed.html,
      provider: block.source?.provider?.name || "",
    };
    normalized.source_url = block.embed.url;
  }

  if (block.attachment) {
    const contentType = (block.attachment.content_type || "").toLowerCase();
    const extension = pickFirstNonEmpty(
      getFileExtension(block.attachment.file_name),
      getFileExtension(block.attachment.url)
    );
    const kind = classifyAttachment(contentType, extension);
    const previewImageUrl = kind === "image" || kind === "gif"
      ? pickFirstNonEmpty(normalized.image?.display, block.attachment.url)
      : pickFirstNonEmpty(normalized.image?.display);
    const previewVideoUrl = kind === "video" ? block.attachment.url : "";
    const previewUrl = kind === "video" || kind === "pdf"
      ? block.attachment.url
      : previewImageUrl;
    const attachmentLabel = pickFirstNonEmpty(
      normalized.title,
      normalized.description,
      block.attachment.file_name,
      "Attachment"
    );
    const kindLabel = getAttachmentKindLabel(kind);

    normalized.attachment = {
      url: block.attachment.url,
      file_name: block.attachment.file_name,
      file_size: block.attachment.file_size,
      content_type: contentType,
      extension,
      kind,
      kind_label: kindLabel,
      type_label: kindLabel,
      display_name: attachmentLabel,
      alt_text: pickFirstNonEmpty(normalized.title, normalized.description, attachmentLabel),
      preview_url: previewUrl,
      preview_image_url: previewImageUrl,
      preview_image: previewImageUrl,
      preview_video_url: previewVideoUrl,
      has_visual_preview: Boolean(previewImageUrl),
      is_image: kind === "image",
      is_gif: kind === "gif",
      is_video: kind === "video",
      is_pdf: kind === "pdf",
      is_model: kind === "model",
      is_audio: kind === "audio",
      is_text: kind === "text",
      is_archive: kind === "archive",
    };
    normalized.source_url = block.attachment.url;
  }

  return normalized;
}

/** Are.na channel blocks → template blocks (omits reserved `styles.css` title). */
export function channelBlocksForTemplate(blocks: ArenaBlock[]): TemplateBlock[] {
  return filterOutChannelStylesBlocks(blocks)
    .map(normalizeBlock)
    .filter((b) => !isReservedStylesCssTitle(b.title));
}

function stripHtmlToPlain(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function getDirectoryRowLabel(block: TemplateBlock): string {
  switch (block.type) {
    case "image":
      return pickFirstNonEmpty(block.title, block.description, "Image");
    case "text":
      return pickFirstNonEmpty(
        block.title,
        stripHtmlToPlain(block.content || "").slice(0, 120),
        "Text"
      );
    case "link":
      return pickFirstNonEmpty(block.link?.title, block.title, block.link?.url, "Link");
    case "media":
      return pickFirstNonEmpty(block.title, block.description, "Media");
    case "attachment":
      return pickFirstNonEmpty(block.attachment?.display_name, block.title, "Attachment");
    default:
      return pickFirstNonEmpty(
        block.title,
        block.description,
        block.id != null ? `Block ${block.id}` : "",
        "Untitled"
      );
  }
}

function sortDirectoryBlocksAlpha(blocks: TemplateBlock[]): TemplateBlock[] {
  const labeled = blocks.map((block) => ({
    block,
    label: getDirectoryRowLabel(block),
  }));
  labeled.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
  return labeled.map((x) => x.block);
}

function directorySearchText(block: TemplateBlock): string {
  const parts: string[] = [block.title, block.description];
  if (block.content) parts.push(stripHtmlToPlain(block.content));
  if (block.link) {
    parts.push(block.link.title, block.link.description, block.link.url);
  }
  if (block.attachment) {
    parts.push(
      block.attachment.display_name,
      block.attachment.type_label,
      block.attachment.kind_label
    );
  }
  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function directoryPreviewUrl(block: TemplateBlock): string {
  switch (block.type) {
    case "image":
      return block.image?.display || "";
    case "link":
      return pickFirstNonEmpty(block.link?.thumbnail, block.image?.display);
    case "attachment":
      if (block.attachment?.kind === "pdf") return "";
      return pickFirstNonEmpty(block.attachment?.preview_image_url, block.attachment?.preview_image);
    default:
      return "";
  }
}

/** Finder grid/list thumbnails — uses Are.na previews when present (incl. PDF poster frames). */
export function finderThumbUrl(block: TemplateBlock): string {
  switch (block.type) {
    case "image":
      return block.image?.display || "";
    case "link":
      return pickFirstNonEmpty(block.link?.thumbnail, block.image?.display);
    case "media":
      return block.image?.display || "";
    case "text":
      return "";
    case "attachment": {
      const a = block.attachment;
      if (!a) return "";
      if (a.is_image || a.is_gif) {
        return pickFirstNonEmpty(
          block.image?.display,
          a.preview_image_url,
          a.preview_image,
          a.url
        );
      }
      if (a.is_video) {
        return pickFirstNonEmpty(
          a.preview_image_url,
          a.preview_image,
          block.image?.display
        );
      }
      if (a.is_pdf) {
        return pickFirstNonEmpty(a.preview_image_url, a.preview_image);
      }
      return pickFirstNonEmpty(
        a.preview_image_url,
        a.preview_image,
        block.image?.display
      );
    }
    default:
      return "";
  }
}

/** URL opened when double-clicking a Finder item (new tab). */
export function finderOpenUrl(block: TemplateBlock): string {
  if (block.type === "link" && block.link?.url) return block.link.url;
  if (block.type === "attachment" && block.attachment?.url) return block.attachment.url;
  return block.arena_url;
}

/** Finder grid/list thumbs: use object-fit contain for PDF / 3D / video posters so previews are not cropped. */
export function finderThumbContain(block: TemplateBlock): boolean {
  if (block.type !== "attachment" || !block.attachment) return false;
  const a = block.attachment;
  return a.is_pdf || a.is_model || a.is_video;
}

function directoryPreviewTextExcerpt(block: TemplateBlock): string {
  if (block.type !== "text" || !block.content) return "";
  const plain = stripHtmlToPlain(block.content);
  if (!plain) return "";
  if (plain.length <= 400) return plain;
  return `${plain.slice(0, 397).trim()}…`;
}

function directoryPreviewVariant(block: TemplateBlock): string {
  if (block.type === "text") {
    return directoryPreviewTextExcerpt(block) ? "text" : "none";
  }
  if (block.type === "attachment" && block.attachment?.kind === "pdf" && block.attachment.url) {
    return "pdf";
  }
  if (directoryPreviewUrl(block)) return "image";
  return "none";
}

function directoryPreviewMediaUrl(block: TemplateBlock): string {
  if (block.type === "attachment" && block.attachment?.kind === "pdf" && block.attachment.url) {
    return block.attachment.url;
  }
  return directoryPreviewUrl(block);
}

function directoryRowHref(block: TemplateBlock): string {
  if (block.type === "link" && block.link?.url) return block.link.url;
  return block.arena_url;
}

/** True when the list row should open in a new tab (outbound link blocks only). Child pages use same-tab navigation. */
function directoryRowExternal(block: TemplateBlock): boolean {
  if (block.type === "link" && block.link?.url) {
    return /^https?:\/\//i.test(block.link.url);
  }
  return false;
}

/** Link blocks only: true when the outbound URL is not on are.na (external / “leaves” the archive). */
function directoryLinkIsOffArena(block: TemplateBlock): boolean {
  if (block.type !== "link" || !block.link?.url) return false;
  const raw = block.link.url.trim();
  if (!raw) return false;
  if (/^mailto:/i.test(raw) || /^tel:/i.test(raw)) return true;
  if (!/^https?:\/\//i.test(raw)) return true;
  try {
    const u = new URL(raw);
    const h = u.hostname.replace(/^www\./, "").toLowerCase();
    return h !== "are.na" && !h.endsWith(".are.na");
  } catch {
    return false;
  }
}

function directoryKindLabel(block: TemplateBlock): string {
  switch (block.type) {
    case "image":
      return "Image";
    case "text":
      return "Text";
    case "link":
      return "Link";
    case "media":
      return "Media";
    case "attachment":
      return block.attachment?.kind_label || "File";
    default:
      return "";
  }
}

/** List row href: outbound link URL, or static child page for other block types. */
function directoryChildHref(block: TemplateBlock): string {
  if (block.type === "link" && block.link?.url) return block.link.url;
  return `block-${block.id}.html`;
}

Handlebars.registerHelper("eq", (a: unknown, b: unknown) => a === b);
Handlebars.registerHelper("gt", (a: unknown, b: unknown) => Number(a) > Number(b));
registerFeatureRequestHandlebarsHelpers(Handlebars);
registerFeatureRequestRowHelpers(Handlebars);
registerImageHelpers(Handlebars);

/**
 * When Are.na omits image pixel dimensions, photography layout falls back to this cycle
 * (otherwise layout uses {@link photoCellClassFromDimensions}).
 */
const PHOTO_CELL_FALLBACK_LAYOUTS = [
  "wide",
  "tall",
  "square",
  "wide",
  "square",
  "tall",
  "square",
  "wide",
] as const;

/** Map intrinsic aspect ratio → CSS cell modifier (12-column bento). */
function photoCellClassFromDimensions(width: number, height: number): string {
  const r = width / height;
  if (r >= 1.95) return "hero";
  if (r >= 1.2) return "wide";
  if (r <= 0.82) return "tall";
  return "square";
}

function photoImageIndexInChannel(blocks: TemplateBlock[], block: TemplateBlock): number {
  let imageIndex = 0;
  for (const item of blocks) {
    if (item.type !== "image") continue;
    if (item.id === block.id) return imageIndex;
    imageIndex++;
  }
  return 0;
}

/** Photography template: bento cell from image aspect ratio when width/height exist; else fallback cycle. */
Handlebars.registerHelper("photoCellClass", (blocks: unknown, block: unknown) => {
  if (!block || typeof block !== "object") return "square";
  const b = block as TemplateBlock;
  if (b.type !== "image" || !b.image) return "square";
  const w = b.image.width;
  const h = b.image.height;
  if (typeof w === "number" && typeof h === "number" && w > 0 && h > 0) {
    return photoCellClassFromDimensions(w, h);
  }
  if (!Array.isArray(blocks)) return "square";
  const idx = photoImageIndexInChannel(blocks as TemplateBlock[], b);
  return PHOTO_CELL_FALLBACK_LAYOUTS[idx % PHOTO_CELL_FALLBACK_LAYOUTS.length] ?? "square";
});

/** Sequence label e.g. `001/A` for stamp metadata on photography template image cells. */
Handlebars.registerHelper("photoImageSeq", (blocks: unknown, block: unknown) => {
  if (!Array.isArray(blocks) || !block || typeof block !== "object") return "001/A";
  const idx = photoImageIndexInChannel(blocks as TemplateBlock[], block as TemplateBlock);
  return `${String(idx + 1).padStart(3, "0")}/A`;
});

Handlebars.registerHelper("isReservedStylesCssTitle", (title: unknown) =>
  typeof title === "string" && isReservedStylesCssTitle(title)
);

function parseDate(dateStr: string): Date | null {
  const parsed = new Date(dateStr);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

Handlebars.registerHelper("formatYear", (dateStr: unknown) => {
  if (typeof dateStr !== "string") return "";
  const parsed = parseDate(dateStr);
  return parsed ? String(parsed.getUTCFullYear()) : "";
});

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

Handlebars.registerHelper("formatDate", (dateStr: string) => {
  const parsed = parseDate(dateStr);
  if (!parsed) return dateStr;
  return `${parsed.getUTCFullYear()}-${pad2(parsed.getUTCMonth() + 1)}-${pad2(parsed.getUTCDate())}`;
});

Handlebars.registerHelper("formatDateTime24", (dateStr: string) => {
  const parsed = parseDate(dateStr);
  if (!parsed) return dateStr;
  return `${parsed.getUTCFullYear()}-${pad2(parsed.getUTCMonth() + 1)}-${pad2(parsed.getUTCDate())} ${pad2(parsed.getUTCHours())}:${pad2(parsed.getUTCMinutes())}`;
});

Handlebars.registerHelper("sortDirectoryBlocksAlpha", (blocks: unknown) => {
  if (!Array.isArray(blocks)) return [];
  return sortDirectoryBlocksAlpha(blocks as TemplateBlock[]);
});

/** Bare `{{directoryLabel}}` passes Handlebars options as the first arg, not the block — use `this` unless arg is an explicit block (e.g. `{{directoryLabel this}}`). */
function directoryLabelHelperArgBlock(arg: unknown, self: TemplateBlock): TemplateBlock {
  if (
    arg !== undefined &&
    arg !== null &&
    typeof arg === "object" &&
    !("lookupProperty" in arg) &&
    typeof (arg as TemplateBlock).id === "number" &&
    typeof (arg as TemplateBlock).type === "string"
  ) {
    return arg as TemplateBlock;
  }
  return self;
}

Handlebars.registerHelper("directoryLabel", function (
  this: TemplateBlock,
  arg?: unknown
) {
  return getDirectoryRowLabel(directoryLabelHelperArgBlock(arg, this));
});
Handlebars.registerHelper("directorySearchText", function (this: TemplateBlock) {
  return directorySearchText(this);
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
Handlebars.registerHelper("directoryPreviewUrl", function (this: TemplateBlock) {
  return directoryPreviewUrl(this);
});
Handlebars.registerHelper("directoryPreviewVariant", function (this: TemplateBlock) {
  return directoryPreviewVariant(this);
});
Handlebars.registerHelper("directoryPreviewMediaUrl", function (this: TemplateBlock) {
  return directoryPreviewMediaUrl(this);
});
Handlebars.registerHelper("directoryPreviewTextAttr", function (this: TemplateBlock) {
  return directoryPreviewTextExcerpt(this);
});
Handlebars.registerHelper("directoryRowHref", function (this: TemplateBlock) {
  return directoryRowHref(this);
});
Handlebars.registerHelper("directoryRowExternal", function (this: TemplateBlock) {
  return directoryRowExternal(this);
});
Handlebars.registerHelper("directoryLinkIsOffArena", function (this: TemplateBlock) {
  return directoryLinkIsOffArena(this);
});
Handlebars.registerHelper("directoryKindLabel", function (this: TemplateBlock) {
  return directoryKindLabel(this);
});
Handlebars.registerHelper("directoryChildHref", function (this: TemplateBlock) {
  return directoryChildHref(this);
});

/** Handlebars escapeExpression equivalent — how {{expr}} output renders URLs in HTML. */
function handlebarsEscape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/`/g, "&#x60;")
    .replace(/=/g, "&#x3D;");
}

/**
 * Rewrite every occurrence of each AssetMap key to its mapped URL — both the
 * raw form and the Handlebars-escaped form templates emit (Are.na image URLs
 * contain `=` padding, which {{expr}} escapes to `&#x3D;`).
 */
/** Compiled once per asset map; reused for index.html and every block page. */
const rewriteCache = new WeakMap<AssetMap, { re: RegExp; lookup: Map<string, string> } | null>();

export function rewriteAssetUrls(html: string, assetMap: AssetMap): string {
  let compiled = rewriteCache.get(assetMap);
  if (compiled === undefined) {
    if (assetMap.size === 0) {
      compiled = null;
    } else {
      const lookup = new Map<string, string>();
      for (const [original, replacement] of assetMap) {
        for (const variant of [original, handlebarsEscape(original)]) {
          if (!lookup.has(variant)) lookup.set(variant, replacement);
        }
      }
      // Longest first so a URL that prefixes another never wins the alternation.
      const alternatives = [...lookup.keys()]
        .sort((a, b) => b.length - a.length)
        .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      compiled = { re: new RegExp(alternatives.join("|"), "g"), lookup };
    }
    rewriteCache.set(assetMap, compiled);
  }
  if (!compiled) return html;
  // One pass over the HTML instead of one full scan per asset (index + every block page).
  return html.replace(compiled.re, (m) => compiled!.lookup.get(m) ?? m);
}


/** Stable short name for a mirrored asset URL. */
export function hashAssetUrl(url: string): string {
  return crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
}

/** File extension for a mirrored asset, from URL path with content-type fallback. */
export function assetExtension(url: string, contentType?: string): string {
  // Try from URL path
  const urlPath = new URL(url).pathname;
  const ext = path.extname(urlPath).toLowerCase();
  if (ext && ext.length <= 5) return ext;

  // Fallback to content-type
  const typeMap: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "application/pdf": ".pdf",
  };
  return (contentType && typeMap[contentType]) || ".bin";
}

/** Single-asset ceiling before buffering (parallel batches multiply memory). */
export const MAX_MIRROR_ASSET_BYTES = 35 * 1024 * 1024;

export type AttachmentMirrorDecision =
  | { mirror: true }
  | { mirror: false; skipReason: string };

/**
 * Only mirror “small” attachments. Videos and similar files are fetched as full
 * bodies when mirroring; buffering several in parallel OOMs constrained
 * environments (Vercel serverless is 1GB).
 */
export function attachmentMirrorDecision(
  att: NonNullable<TemplateBlock["attachment"]>
): AttachmentMirrorDecision {
  const { kind, file_size: size } = att;
  if (kind === "video" || kind === "audio" || kind === "model" || kind === "archive") {
    return { mirror: false, skipReason: `kind_not_mirrored:${kind}` };
  }
  if (kind === "pdf") {
    if (typeof size === "number" && size > 0 && size <= 15 * 1024 * 1024) {
      return { mirror: true };
    }
    return {
      mirror: false,
      skipReason: `pdf_size_policy_bytes=${typeof size === "number" ? size : "unknown"}`,
    };
  }
  if (typeof size === "number" && size > MAX_MIRROR_ASSET_BYTES) {
    return { mirror: false, skipReason: `file_size_cap_bytes=${size}` };
  }
  return { mirror: true };
}

/**
 * Deduplicated asset URLs worth mirroring (block images, link thumbnails,
 * mirrorable attachments, channel avatar), plus per-reason attachment skips.
 */
export function collectMirrorableAssetUrls(
  blocks: TemplateBlock[],
  avatarUrl: string
): { urls: string[]; attachmentSkipReasons: Record<string, number> } {
  const urls: string[] = [];
  const attachmentSkipReasons: Record<string, number> = {};

  for (const block of blocks) {
    if (block.image) {
      if (block.image.display) urls.push(block.image.display);
      if (block.image.original && block.image.original !== block.image.display) urls.push(block.image.original);
    }
    if (block.link?.thumbnail) urls.push(block.link.thumbnail);
    const att = block.attachment;
    if (att?.url) {
      const d = attachmentMirrorDecision(att);
      if (d.mirror) {
        urls.push(att.url);
      } else {
        attachmentSkipReasons[d.skipReason] =
          (attachmentSkipReasons[d.skipReason] || 0) + 1;
      }
    }
  }

  if (avatarUrl) urls.push(avatarUrl);

  return { urls: [...new Set(urls.filter(Boolean))], attachmentSkipReasons };
}

function applyStaticPageFinishes(
  html: string,
  opts: {
    styleContent: string;
    faviconURI: string;
    gardenFooter: string;
    themeFontLinks: string;
    themeOverrideCss: string;
    effectiveCustomCss: string;
    seo?: SiteSeoContext | null;
    lang?: string;
  },
  page?: TemplateBlock
): string {
  let out = opts.lang ? applyHtmlLang(html, opts.lang) : html;
  if (opts.styleContent) {
    out = out.replace(
      /<link[^>]*rel=["']stylesheet["'][^>]*href=["']style\.css["'][^>]*\/?>/i,
      `<style>${opts.styleContent}</style>`
    );
  }
  out = out.replace(
    "</head>",
    `${opts.seo ? siteSeoHead(opts.seo, page) : ""}<link rel="icon" type="image/svg+xml" href="${opts.faviconURI}">\n${IMG_DIMS_CSS}\n</head>`
  );
  if (out.includes("</body>")) {
    out = out.replace("</body>", `${opts.gardenFooter}\n</body>`);
  } else {
    out += opts.gardenFooter;
  }
  const themeInjection =
    opts.themeFontLinks +
    (opts.themeOverrideCss ? `<style>${escapeCssForStyleTag(opts.themeOverrideCss)}</style>\n` : "");
  if (themeInjection) {
    out = out.replace("</head>", `${themeInjection}</head>`);
  }
  if (opts.effectiveCustomCss) {
    // Site CSS can come from a channel's styles.css block (any channel collaborator) — never let it
    // close the <style> element.
    const siteCssInjection = `<style id="tiny-garden-site-css">\n${escapeCssForStyleTag(opts.effectiveCustomCss)}\n</style>\n`;
    if (out.includes("</head>")) {
      out = out.replace("</head>", `${siteCssInjection}</head>`);
    } else {
      out = siteCssInjection + out;
    }
  }
  return out;
}

/** Templates that emit a static child page per block from block-detail.hbs/block-page.hbs. */
const BLOCK_PAGE_TEMPLATES = new Set(["directory", "feature-requests"]);

async function emitBlockDetailPages(params: {
  siteTemplate: string;
  templateDir: string;
  siteData: SiteData;
  styleContent: string;
  finishOpts: Parameters<typeof applyStaticPageFinishes>[1];
  assetMap: AssetMap;
  files: Map<string, string>;
}): Promise<void> {
  if (!BLOCK_PAGE_TEMPLATES.has(params.siteTemplate)) return;
  const detailPath = path.join(params.templateDir, "block-detail.hbs");
  const pagePath = path.join(params.templateDir, "block-page.hbs");
  const detailSrc = await fs.readFile(detailPath, "utf-8").catch(() => null);
  const pageSrc = await fs.readFile(pagePath, "utf-8").catch(() => null);
  if (!detailSrc || !pageSrc) return;
  // Per-render partials (not registerPartial): concurrent builds share the Handlebars instance.
  const partials = { blockDetail: Handlebars.compile(detailSrc) };
  const pageTemplate = Handlebars.compile(pageSrc);
  for (const block of params.siteData.blocks) {
    let pageHtml = pageTemplate(
      { ...params.siteData, block, styles: params.styleContent },
      { partials }
    );
    pageHtml = applyStaticPageFinishes(pageHtml, params.finishOpts, block);
    if (params.assetMap.size > 0) {
      pageHtml = rewriteAssetUrls(pageHtml, params.assetMap);
    }
    params.files.set(`block-${block.id}.html`, pageHtml);
  }
}

export interface BuildStaticSiteInput {
  channel: SiteData["channel"];
  blocks: TemplateBlock[];
  /** Template slug; must be a directory under templatesDir containing index.hbs. */
  template: string;
  /** Defaults to `<cwd>/templates`. */
  templatesDir?: string;
  subdomain: string;
  /** Full public URL of the site (exposed to templates as `site.url`). */
  siteUrl: string;
  /** Resolved custom CSS (site + channel styles.css), already merged. */
  customCss?: string;
  /** JSON string as stored on Site.themeColors ({background,text,accent,border}). */
  themeColors?: string | null;
  /** JSON string as stored on Site.themeFonts ({heading,body}). */
  themeFonts?: string | null;
  /** Favicon/footer plant seed; defaults to a seed derived from the subdomain. */
  iconSeed?: number | null;
  /** ISO timestamp exposed as site.built_at; defaults to now. Pass a fixed value for reproducible builds. */
  builtAt?: string;
  /** "made with tiny.garden" footer. On by default; self-hosters may disable or repoint it. */
  attribution?: {
    enabled?: boolean;
    url?: string;
  };
  /** URL rewrites applied to all emitted pages (mirrored assets). Empty/omitted = keep source URLs. */
  assetMap?: AssetMap;
  /** `<html lang>` for generated pages (Site.lang). Omitted = leave the template's value. */
  lang?: string;
  /**
   * App origin for SEO head tags, JSON-LD and llms.txt. Omit to skip SEO extras
   * (self-hosted exports without a tiny.garden app).
   */
  appUrl?: string;
}

export interface BuildStaticSiteOutput {
  /**
   * filename → contents: index.html, any block-*.html child pages (CSS inlined), plus
   * feed.xml and (when appUrl is set) llms.txt. Use contentTypeForSiteFile() when uploading.
   */
  files: Map<string, string>;
  siteData: SiteData;
}

/**
 * Generate a complete static site from normalized channel data.
 * Reads only the template directory; writes nothing — callers persist the file map.
 */
export async function buildStaticSite(
  input: BuildStaticSiteInput
): Promise<BuildStaticSiteOutput> {
  const templatesDir = input.templatesDir || path.join(process.cwd(), "templates");
  const templateDir = path.join(templatesDir, input.template);
  const effectiveCustomCss = input.customCss || "";

  let templateSource: string;
  try {
    templateSource = await fs.readFile(path.join(templateDir, "index.hbs"), "utf-8");
  } catch {
    throw new Error(`Unknown template "${input.template}".`);
  }

  let siteData: SiteData = {
    channel: input.channel,
    blocks: input.blocks,
    site: {
      subdomain: input.subdomain,
      url: input.siteUrl,
      template: input.template,
      // Rendered raw inside <style> by several templates.
      custom_css: escapeCssForStyleTag(effectiveCustomCss),
      built_at: input.builtAt || new Date().toISOString(),
    },
  };
  siteData = enrichFeatureRequestSiteData(siteData);

  const styleContent = await fs.readFile(
    path.join(templateDir, "style.css"),
    "utf-8"
  ).catch(() => "");

  const blockPartialSource = await fs.readFile(
    path.join(templateDir, "block.hbs"),
    "utf-8"
  ).catch(() => null);

  // Per-render partials (not registerPartial): concurrent builds of different
  // templates would otherwise share one global "block" partial.
  const partials: Record<string, HandlebarsTemplateDelegate> = {};
  if (blockPartialSource) {
    partials.block = Handlebars.compile(blockPartialSource);
  }

  // Build theme override CSS from saved colors/fonts
  let themeOverrideCss = "";
  if (input.themeColors) {
    try {
      const c = JSON.parse(input.themeColors) as Record<string, unknown>;
      const bg = safeCssColor(c.background);
      const text = safeCssColor(c.text);
      const accent = safeCssColor(c.accent);
      const border = safeCssColor(c.border);
      const vars = [
        bg && `--color-bg: ${bg};`,
        text && `--color-text: ${text};`,
        accent && `--color-accent: ${accent};`,
        border && `--color-border: ${border};`,
      ].filter(Boolean);
      if (vars.length) themeOverrideCss += `:root { ${vars.join(" ")} }\n`;
      const bodyDecl = [bg && `background-color: ${bg};`, text && `color: ${text};`].filter(Boolean);
      if (bodyDecl.length) themeOverrideCss += `body { ${bodyDecl.join(" ")} }\n`;
      if (accent) themeOverrideCss += `a { color: ${accent}; }\n`;
    } catch {}
  }
  let themeFontLinks = "";
  if (input.themeFonts) {
    try {
      const f = JSON.parse(input.themeFonts);
      const heading = f.heading || "system";
      const body = f.body || "system";
      themeOverrideCss += `:root {
  --tg-font-heading: ${fontFamilyCSS(heading)};
  --tg-font-body: ${fontFamilyCSS(body)};
}
`;
      if (f.heading && f.heading !== "system") {
        themeOverrideCss += `h1, h2, h3, h4, h5, h6 { font-family: ${fontFamilyCSS(f.heading)}; }\n`;
      }
      if (f.body && f.body !== "system") {
        themeOverrideCss += `body { font-family: ${fontFamilyCSS(f.body)}; }\n`;
      }
      // Google Fonts link tags
      themeFontLinks = googleFontsLinkTag([f.heading, f.body].filter(Boolean));
    } catch {}
  }

  const iconSeed = input.iconSeed ?? seedFromSubdomain(input.subdomain);
  const faviconURI = generatePlantDataURI(iconSeed);
  const attributionEnabled = input.attribution?.enabled !== false;
  const attributionUrl = input.attribution?.url || "https://tiny.garden";
  const plantSVGInline = generatePlantSVG(iconSeed).replace(/"/g, "'");
  const sourceChannelUrl = arenaChannelUrl(siteData.channel);
  const gardenFooter = attributionEnabled
    ? `<footer style="margin-top:3rem;padding:1rem 0;border-top:1px solid #e5e5e5;text-align:center;font-size:11px;color:#999;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <a href="${attributionUrl}" target="_blank" rel="noopener" style="color:#999;text-decoration:none;display:inline-flex;align-items:center;gap:4px">
    <span style="display:inline-block;width:16px;height:16px">${plantSVGInline}</span>
    made with tiny.garden
  </a>${
    sourceChannelUrl
      ? `
  <span aria-hidden="true"> · </span>
  <a href="${Handlebars.escapeExpression(sourceChannelUrl)}" target="_blank" rel="noopener" style="color:#999;text-decoration:none">source on Are.na</a>`
      : ""
  }
</footer>`
    : "";

  const seo = input.appUrl ? siteSeoContext(siteData, input.appUrl) : null;
  const finishOpts = {
    styleContent,
    faviconURI,
    gardenFooter,
    themeFontLinks,
    themeOverrideCss,
    effectiveCustomCss,
    seo,
    lang: input.lang,
  };

  const assetMap: AssetMap = input.assetMap || new Map();

  const template = Handlebars.compile(templateSource);
  let html = template({ ...siteData, styles: styleContent }, { partials });
  html = applyStaticPageFinishes(html, finishOpts);
  if (assetMap.size > 0) {
    html = rewriteAssetUrls(html, assetMap);
  }

  const files = new Map<string, string>();
  await emitBlockDetailPages({
    siteTemplate: input.template,
    templateDir,
    siteData,
    styleContent,
    finishOpts,
    assetMap,
    files,
  });
  files.set("index.html", html);

  const blockPages = BLOCK_PAGE_TEMPLATES.has(input.template);
  files.set("feed.xml", buildSiteFeed(siteData, { blockPages }));
  if (seo) files.set("llms.txt", buildSiteLlmsTxt(seo, { blockPages }));

  return { files, siteData };
}

/** Content-Type for a file emitted by buildStaticSite. */
export function contentTypeForSiteFile(filename: string): string {
  if (filename.endsWith(".xml")) return "application/rss+xml";
  if (filename.endsWith(".txt")) return "text/plain";
  return "text/html";
}
