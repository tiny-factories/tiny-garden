import Anthropic from "@anthropic-ai/sdk";
import { readFile } from "fs/promises";
import path from "path";

import { BUILTIN_FONTS, GOOGLE_FONTS } from "./fonts";
import { escapeCssForStyleTag } from "./css-safety";
import type { TokenUsage } from "./ai-pricing";
import {
  DEFAULT_THEME_COLORS,
  DEFAULT_THEME_FONTS,
  type ThemeColors,
  type ThemeFonts,
  expandThemeHex,
  normalizeFontToken,
} from "./theme-css-tokens";

const MAX_CUSTOM_CSS_CHARS = 48_000;

export type AiSiteThemeResult = {
  colors: ThemeColors;
  fonts: ThemeFonts;
  customCss: string | null;
  notes: string | null;
};

function extractJsonObject(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object in model response");
  }
  return text.slice(start, end + 1);
}

function coerceColors(raw: unknown): ThemeColors {
  const d = DEFAULT_THEME_COLORS;
  if (!raw || typeof raw !== "object") return { ...d };
  const o = raw as Record<string, unknown>;
  const pick = (k: keyof ThemeColors) => {
    const v = o[k];
    if (typeof v !== "string") return d[k];
    return expandThemeHex(v) ?? d[k];
  };
  return {
    background: pick("background"),
    text: pick("text"),
    accent: pick("accent"),
    border: pick("border"),
  };
}

function coerceFonts(raw: unknown): ThemeFonts {
  const d = DEFAULT_THEME_FONTS;
  if (!raw || typeof raw !== "object") return { ...d };
  const o = raw as Record<string, unknown>;
  const pick = (k: keyof ThemeFonts) => {
    const v = o[k];
    if (typeof v !== "string") return d[k];
    return normalizeFontToken(v) ?? d[k];
  };
  return {
    heading: pick("heading"),
    body: pick("body"),
  };
}

function sanitizeCustomCss(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!t) return null;
  if (t.length > MAX_CUSTOM_CSS_CHARS) {
    return escapeCssForStyleTag(t.slice(0, MAX_CUSTOM_CSS_CHARS));
  }
  if (/@import\b/i.test(t)) {
    return null;
  }
  return escapeCssForStyleTag(t);
}

export function parseAiThemeJson(text: string): AiSiteThemeResult {
  const json = extractJsonObject(text);
  const parsed = JSON.parse(json) as Record<string, unknown>;
  return {
    colors: coerceColors(parsed.colors),
    fonts: coerceFonts(parsed.fonts),
    customCss: sanitizeCustomCss(parsed.customCss),
    notes: typeof parsed.notes === "string" ? parsed.notes.trim() || null : null,
  };
}

/** Per-file cap so one unusually large template can't blow up the prompt. */
const MAX_TEMPLATE_FILE_CHARS = 40_000;

/**
 * Template name/description plus its real source (index.hbs, block.hbs, style.css), so the
 * model writes CSS against selectors and variables that actually exist.
 */
async function loadTemplateContext(templateSlug: string): Promise<string> {
  const root = path.join(process.cwd(), "templates", templateSlug);
  let header = `Template slug: ${templateSlug}`;
  try {
    const meta = JSON.parse(await readFile(path.join(root, "meta.json"), "utf8")) as {
      name?: string;
      description?: string;
    };
    header = `Template "${meta.name ?? templateSlug}" (${templateSlug}): ${meta.description ?? ""}`;
  } catch {
    /* meta is optional for the prompt */
  }

  const files: string[] = [];
  for (const name of ["index.hbs", "block.hbs", "style.css"]) {
    const src = await readFile(path.join(root, name), "utf8").catch(() => null);
    if (!src) continue;
    const body =
      src.length > MAX_TEMPLATE_FILE_CHARS
        ? `${src.slice(0, MAX_TEMPLATE_FILE_CHARS)}\n/* … truncated … */`
        : src;
    files.push(`<file name="${name}">\n${body}\n</file>`);
  }
  return [header, ...files].join("\n\n");
}

function fontInstructions(): string {
  const builtins = Object.keys(BUILTIN_FONTS).join(", ");
  const sampleGoogle = GOOGLE_FONTS.slice(0, 12).join(", ");
  return `Font tokens (heading and body) MUST be one of:
- Built-in: ${builtins}
- Google Font: prefix with gf: and use an exact name from the curated list, e.g. gf:Inter, gf:Merriweather. Examples: ${sampleGoogle}, … (match spelling from common web fonts; prefer fonts from this list when possible).`;
}

export function buildAiSiteThemeSystemPrompt(): string {
  return `You design the look of a static website generated from an Are.na channel. The site owner describes what they want in plain language, and you turn it into a theme.

How a theme is applied:
- The template's HTML is fixed (Handlebars, shown below). You can't change markup, only style it.
- Theme colors and fonts become CSS variables: --color-bg, --color-text, --color-accent, --color-border, and --tg-font-heading / --tg-font-body (resolved from the font tokens you choose).
- customCss is injected after the template's own style.css, so it can override anything in it: layout (grid, flex, columns, widths, gaps), typography (sizes, weights, letter-spacing, case), spacing, borders, image treatment, hover states, and the template's own custom properties.

${fontInstructions()}

Writing customCss:
- Target the real class names and custom properties from the template source below. Don't invent selectors that aren't in the markup.
- Make the result clearly reflect the request. If someone asks for a grid, a magazine feel or bigger type, change the layout and scale, not just the colors.
- Use var(--color-*) for colors so the theme stays consistent. No @import (fonts load from the font tokens). Don't repeat a :root block for the theme colors.
- Design for the owner's actual content (described in the request when known): image-heavy channels want image-led layouts; text-heavy channels want readable measure and type.
- Keep it working on small screens; include a media query when you change the layout.

When refining an existing theme:
- You get the current theme JSON, including its customCss. Return a complete theme each time, with customCss rewritten as a whole stylesheet, not a small patch on top.
- Apply the new request fully and visibly. Keep earlier choices the owner didn't ask to change, but don't hold back on the part they did ask about.

Output a single JSON object only, no markdown fences, with this exact shape:
{
  "colors": { "background": "#...", "text": "#...", "accent": "#...", "border": "#..." },
  "fonts": { "heading": "system or gf:...", "body": "system or gf:..." },
  "customCss": string or null,
  "notes": string (one short sentence for the owner about what changed)
}
Colors are 6-digit hex like #1a2b3c.`;
}

/** Validate theme JSON from the client (same rules as AI output) for admin-only site create. */
export function themeToDbFields(input: unknown):
  | { themeColors: string; themeFonts: string; customCss?: string }
  | null {
  if (input == null || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const colors = coerceColors(o.colors);
  const fonts = coerceFonts(o.fonts);
  const customCss = sanitizeCustomCss(o.customCss);
  const out: { themeColors: string; themeFonts: string; customCss?: string } = {
    themeColors: JSON.stringify(colors),
    themeFonts: JSON.stringify(fonts),
  };
  if (customCss) out.customCss = customCss;
  return out;
}

/** Default model; override with ANTHROPIC_MODEL. */
const DEFAULT_THEME_MODEL = "claude-sonnet-5-5";

export async function generateAiSiteTheme(input: {
  userPrompt: string;
  templateSlug: string;
  /** Theme currently shown in the preview; when set, the prompt is a refinement of it. */
  current?: AiSiteThemeResult | null;
  /** Earlier requests in this conversation, oldest first. */
  history?: string[];
  /** Plain-text summary of the owner's channel content (see summarizeChannelForTheme). */
  channelSummary?: string | null;
  /**
   * Called as soon as the model responds (before parsing), with the model that served the
   * request and its token usage, so spend is recorded even if the output is unusable.
   */
  onUsage?: (info: { model: string; usage: TokenUsage }) => void;
}): Promise<AiSiteThemeResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  const model = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_THEME_MODEL;
  const templateContext = await loadTemplateContext(input.templateSlug);

  const content = [
    input.channelSummary ? `The owner's channel:\n${input.channelSummary}` : "",
    input.current
      ? [
          "The owner is refining the theme below.",
          input.history?.length
            ? `Earlier requests (oldest first):\n${input.history.map((h) => `- ${h}`).join("\n")}`
            : "",
          `Current theme JSON:\n${JSON.stringify(input.current)}`,
          `New request:\n---\n${input.userPrompt.trim()}\n---`,
        ]
          .filter(Boolean)
          .join("\n\n")
      : `The owner described the site they want. Propose a theme.\n\n---\n${input.userPrompt.trim()}\n---`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const client = new Anthropic({ apiKey });
  const msg = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    output_config: { effort: "medium" },
    // On a safety decline, the API retries on a suitable fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Instructions + template source are identical across a conversation's turns: cache them.
    system: [
      { type: "text", text: buildAiSiteThemeSystemPrompt() },
      {
        type: "text",
        text: `Template source:\n\n${templateContext}`,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [{ role: "user", content }],
  });

  input.onUsage?.({
    model: msg.model,
    usage: {
      inputTokens: msg.usage.input_tokens ?? 0,
      outputTokens: msg.usage.output_tokens ?? 0,
      cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
    },
  });

  if (msg.stop_reason === "refusal") {
    throw new Error("The AI declined this request. Try describing the look differently.");
  }
  if (msg.stop_reason === "max_tokens") {
    throw new Error("The AI response was cut off. Try a simpler request.");
  }
  const block = msg.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") {
    throw new Error("Empty model response");
  }

  return parseAiThemeJson(block.text);
}
