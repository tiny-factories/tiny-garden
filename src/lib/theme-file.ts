import { readFile } from "fs/promises";
import path from "path";

import { parseAiThemeJson, type AiSiteThemeResult } from "./ai-site-theme";
import { BUILTIN_FONTS, GOOGLE_FONTS } from "./fonts";
import {
  DEFAULT_THEME_COLORS,
  DEFAULT_THEME_FONTS,
  expandThemeHex,
} from "./theme-css-tokens";

/**
 * The tiny.garden theme file: one Markdown doc that explains how to theme a site
 * (for a person or their AI agent) and carries the theme itself in a fenced
 * ```json block. Download it, edit it (or hand it to an agent), upload it again.
 */

export const THEME_FILE_VERSION = 1;
const MAX_UPLOAD_CHARS = 200_000;

export type ThemeFileResult = AiSiteThemeResult & {
  /** Template slug named in the file, if any (caller must validate it). */
  template: string | null;
};

async function readTemplateFiles(slug: string) {
  const root = path.join(process.cwd(), "templates", slug);
  const [metaRaw, styleCss, indexHbs, blockHbs] = await Promise.all([
    readFile(path.join(root, "meta.json"), "utf8").catch(() => "{}"),
    readFile(path.join(root, "style.css"), "utf8").catch(() => ""),
    readFile(path.join(root, "index.hbs"), "utf8").catch(() => ""),
    readFile(path.join(root, "block.hbs"), "utf8").catch(() => ""),
  ]);
  let meta: { name?: string; description?: string } = {};
  try {
    meta = JSON.parse(metaRaw);
  } catch {}
  return { meta, styleCss, indexHbs, blockHbs };
}

/** Longest run of backticks in `s`, so embedded code can't close our fence early. */
function fenceFor(s: string): string {
  const runs = s.match(/`+/g) ?? [];
  const longest = runs.reduce((n, r) => Math.max(n, r.length), 0);
  return "`".repeat(Math.max(3, longest + 1));
}

function codeBlock(lang: string, body: string): string {
  const fence = fenceFor(body);
  return `${fence}${lang}\n${body.trimEnd()}\n${fence}`;
}

export async function buildThemeGuide(input: {
  templateSlug: string;
  theme?: AiSiteThemeResult | null;
  siteUrl?: string;
}): Promise<string> {
  const { meta, styleCss, indexHbs, blockHbs } = await readTemplateFiles(input.templateSlug);
  const name = meta.name ?? input.templateSlug;
  const theme = input.theme ?? null;
  const themeJson = {
    tinyGardenTheme: THEME_FILE_VERSION,
    template: input.templateSlug,
    colors: theme?.colors ?? DEFAULT_THEME_COLORS,
    fonts: theme?.fonts ?? DEFAULT_THEME_FONTS,
    customCss: theme?.customCss ?? null,
    notes: theme?.notes ?? null,
  };
  const base = input.siteUrl?.replace(/\/$/, "") ?? "https://tiny.garden";

  return `# tiny.garden theme: ${name}

This file is a theme for a [tiny.garden](${base}) site, plus everything needed to change it. Edit it yourself or give it to an AI agent, then upload it on the **New site** page (**Upload a theme file**, or the upload button next to the template name).

**For agents:** only the \`json\` block under "The theme" is read on upload. Change the values there and keep the shape. Everything else in this file is reference.

## The theme

${codeBlock("json", JSON.stringify(themeJson, null, 2))}

| Field | What it does |
| --- | --- |
| \`template\` | Layout to use: \`${input.templateSlug}\` (${name}). See the template list at ${base}/templates. |
| \`colors\` | Four hex colors: \`background\`, \`text\`, \`accent\` (links, highlights), \`border\` (rules, dividers). |
| \`fonts\` | \`heading\` and \`body\`. Must be one of the font tokens below. |
| \`customCss\` | Optional CSS added after the template's own CSS. Use it for layout and detail changes. No \`@import\`. Max 48,000 characters. |
| \`notes\` | Optional one-line description of the direction. Shown in the editor. |

## Fonts

Built-in: ${Object.keys(BUILTIN_FONTS).map((f) => `\`${f}\``).join(", ")}.

Google Fonts, written as \`gf:Name\`: ${GOOGLE_FONTS.map((f) => `\`gf:${f}\``).join(", ")}.

## How theming works

On build, tiny.garden turns \`colors\` and \`fonts\` into CSS variables and adds them to the page:

${codeBlock("css", `:root {
  --color-bg: <colors.background>;
  --color-text: <colors.text>;
  --color-accent: <colors.accent>;
  --color-border: <colors.border>;
  --tg-font-heading: <fonts.heading>;
  --tg-font-body: <fonts.body>;
}
body { background-color: var(--color-bg); color: var(--color-text); }
a { color: var(--color-accent); }`)}

Then \`customCss\` is added last, so it wins over the template. Good \`customCss\`:

- Uses the variables above instead of repeating colors, so the theme stays consistent.
- Targets the class names in the template markup below.
- Keeps every block type readable: \`image\`, \`text\`, \`link\`, \`media\` (embeds) and \`attachment\` (files).
- Works on small screens (the templates switch to one column around 600px).

## Site content

Each site is an Are.na channel. Every block in the channel becomes an item with a \`type\` (\`image\`, \`text\`, \`link\`, \`media\` or \`attachment\`), a \`title\`, a \`description\`, a \`created_at\` date, and type-specific fields like \`image.display\`, \`content\` (HTML for text blocks), \`link.url\` or \`embed.html\`. You can't change the content from here, only how it looks.

## Template reference: ${name}

${meta.description ? `${meta.description}\n\n` : ""}The template's markup (Handlebars) and CSS, for writing \`customCss\` that targets the right elements.

### index.hbs

${codeBlock("handlebars", indexHbs)}
${blockHbs ? `\n### block.hbs\n\n${codeBlock("handlebars", blockHbs)}\n` : ""}
### style.css

${codeBlock("css", styleCss)}
`;
}

/** Pull `--color-*` / `--tg-font-*` values out of plain CSS, if a stylesheet defines them. */
function colorsFromCss(css: string) {
  const grab = (prop: string) => {
    const m = css.match(new RegExp(`${prop}\\s*:\\s*(#[0-9a-fA-F]{3,8})`));
    return m ? expandThemeHex(m[1]) : null;
  };
  const found = {
    background: grab("--color-bg") ?? grab("--color-background"),
    text: grab("--color-text"),
    accent: grab("--color-accent"),
    border: grab("--color-border"),
  };
  return Object.values(found).some(Boolean) ? found : null;
}

/**
 * Parse an uploaded theme: our Markdown theme file, a bare theme JSON, or a CSS
 * file. Everything goes through `parseAiThemeJson`, the same validation as AI output.
 */
export function parseThemeFile(text: string, filename: string): ThemeFileResult {
  if (text.length > MAX_UPLOAD_CHARS) {
    throw new Error("That file is too large. Theme files should be under 200 KB.");
  }
  const lower = filename.toLowerCase();
  const pickTemplate = (raw: unknown) =>
    typeof raw === "string" && /^[a-z0-9-]+$/.test(raw) ? raw : null;

  if (lower.endsWith(".css")) {
    const parsedColors = colorsFromCss(text);
    const result = parseAiThemeJson(
      JSON.stringify({
        colors: { ...DEFAULT_THEME_COLORS, ...stripNulls(parsedColors ?? {}) },
        fonts: DEFAULT_THEME_FONTS,
        customCss: text,
        notes: `Imported from ${filename}`,
      })
    );
    return { ...result, template: null };
  }

  let json: string | null = null;
  if (lower.endsWith(".json")) {
    json = text;
  } else {
    // Markdown: prefer the json block that looks like a theme.
    const blocks = [...text.matchAll(/(`{3,})json[^\n]*\n([\s\S]*?)\n\1/g)].map((m) => m[2]);
    json = blocks.find((b) => /"colors"\s*:/.test(b)) ?? blocks[0] ?? null;
    if (!json && /"colors"\s*:/.test(text)) json = text;
  }
  if (!json) {
    throw new Error(
      "Couldn't find a theme in that file. Upload a tiny.garden theme file (.md), a theme .json, or a .css file."
    );
  }

  let raw: Record<string, unknown>;
  try {
    const start = json.indexOf("{");
    const end = json.lastIndexOf("}");
    raw = JSON.parse(json.slice(start, end + 1));
  } catch {
    throw new Error("The theme JSON in that file isn't valid JSON.");
  }
  if (!raw || typeof raw !== "object" || !("colors" in raw || "fonts" in raw || "customCss" in raw)) {
    throw new Error("That JSON doesn't look like a theme (expected colors, fonts or customCss).");
  }
  const result = parseAiThemeJson(JSON.stringify(raw));
  return { ...result, template: pickTemplate(raw.template) };
}

function stripNulls<T extends Record<string, string | null>>(o: T): Partial<Record<keyof T, string>> {
  const out: Partial<Record<keyof T, string>> = {};
  for (const [k, v] of Object.entries(o)) if (v) out[k as keyof T] = v;
  return out;
}
