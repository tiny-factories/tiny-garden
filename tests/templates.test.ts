/**
 * Template smoke tests: every template on disk renders through the real preview
 * route (src/app/api/templates/preview/route.ts) with the sample channel in
 * src/lib/mock-data.ts. The database and Are.na are mocked out.
 */
import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Delay for the mocked example-channel lookup. The concurrency test raises it so
// two renders overlap the way they do when /site/new loads many previews.
const dbDelay = { ms: 0 };

vi.mock("@/lib/db", () => ({
  prisma: {
    templateExampleChannel: {
      findUnique: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, dbDelay.ms));
        return null;
      }),
    },
    site: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock("@/lib/template-example-token", () => ({
  getArenaTokenForTemplateExamples: vi.fn(async () => null),
  TEMPLATE_EXAMPLES_CACHE_TAG: "template-examples",
}));

const { GET } = await import("@/app/api/templates/preview/route");
const { MOCK_SITE_DATA } = await import("@/lib/mock-data");

const TEMPLATES_DIR = path.join(process.cwd(), "templates");
const templates = fs
  .readdirSync(TEMPLATES_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(TEMPLATES_DIR, e.name, "meta.json")))
  .map((e) => e.name)
  .sort();

function read(slug: string, file: string): string {
  const p = path.join(TEMPLATES_DIR, slug, file);
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
}

async function render(slug: string, query = ""): Promise<{ status: number; html: string }> {
  const res = await GET(
    new NextRequest(`https://localhost/api/templates/preview?template=${slug}${query}`)
  );
  return { status: res.status, html: await res.text() };
}

/** Templates rebuilt on the shared base (docs/template-design-standards.md). */
const BASE_MARKER = "tiny.garden template base (v1)";
const usesBase = (slug: string) => read(slug, "style.css").includes(BASE_MARKER);

beforeEach(() => {
  dbDelay.ms = 0;
});

it("finds templates on disk", () => {
  expect(templates.length).toBeGreaterThan(5);
});

describe.each(templates)("template: %s", (slug) => {
  it("has valid meta.json", () => {
    const meta = JSON.parse(read(slug, "meta.json"));
    expect(typeof meta.name).toBe("string");
    expect(meta.name.length).toBeGreaterThan(0);
    expect(typeof meta.description).toBe("string");
  });

  it("renders the sample channel without errors", async () => {
    const { status, html } = await render(slug);
    expect(status).toBe(200);
    expect(html).toContain("<html");
    expect(html).not.toContain("[object Object]");
    expect(html).not.toMatch(/\{\{[^}]*\}\}/); // no unrendered Handlebars
    expect(html).not.toMatch(/>\s*undefined\s*</);
  });

  it("renders the channel title", async () => {
    const { html } = await render(slug);
    // Handlebars escapes &, so compare against the escaped title.
    const title = MOCK_SITE_DATA.channel.title.replace(/&/g, "&amp;");
    expect(html).toContain(title);
  });

  it("renders theme tokens when a theme is applied", async () => {
    const { html } = await render(slug, "&bg=%23101418&text=%23e8e2d0&headingFont=gf:Fraunces");
    expect(html).toContain("--color-bg: #101418");
    expect(html).toContain("fonts.googleapis.com");
  });
});

/** Every block type in the sample data should leave a trace in templates that show all blocks. */
describe.each(templates.filter(usesBase))("block coverage: %s", (slug) => {
  it("renders text, link, attachment and media blocks", async () => {
    const { html } = await render(slug);
    const text = MOCK_SITE_DATA.blocks.find((b) => b.type === "text" && b.content)!;
    const link = MOCK_SITE_DATA.blocks.find((b) => b.type === "link")!;
    const attachment = MOCK_SITE_DATA.blocks.find((b) => b.type === "attachment")!;
    const media = MOCK_SITE_DATA.blocks.find((b) => b.type === "media")!;
    expect(html).toContain("<em>relationship</em>"); // text block HTML is not escaped
    expect(text).toBeTruthy();
    expect(html).toContain(link.link!.url);
    expect(html).toContain(attachment.attachment!.file_name);
    expect(html).toContain("youtube.com/embed/");
    expect(media).toBeTruthy();
  });
});

/** Class names used in markup must exist in the CSS (the Event/Library/Map bug). */
function classesInMarkup(src: string): string[] {
  const out = new Set<string>();
  // <html>/<body> classes are namespace hooks (e.g. body.ev); they needn't be styled.
  const withoutRoot = src.replace(/<(?:html|body)\b[^>]*>/g, "");
  for (const m of withoutRoot.matchAll(/class="([^"]*)"/g)) {
    // Drop Handlebars expressions; keep only literal class tokens.
    const literal = m[1].replace(/\{\{[\s\S]*?\}\}/g, " ");
    for (const c of literal.split(/\s+/)) {
      if (/^[a-zA-Z][\w-]*$/.test(c) && !c.endsWith("-")) out.add(c);
    }
  }
  return [...out];
}

/** State and JS-hook classes that are fine to leave unstyled. */
const UNSTYLED_OK = new Set(["js", "is-active", "is-visible", "is-open", "sr-only"]);

describe.each(templates.filter(usesBase))("markup/CSS match: %s", (slug) => {
  it("every class in index.hbs and block.hbs is styled", () => {
    const css = read(slug, "style.css");
    const markup = read(slug, "index.hbs") + read(slug, "block.hbs");
    const styled = (c: string) => new RegExp(`\\.${c}(?![\\w-])`).test(css);
    const missing = classesInMarkup(markup).filter((c) => {
      if (UNSTYLED_OK.has(c) || styled(c)) return false;
      // BEM modifier (lib-thumb--empty) is fine when its base class is styled.
      const base = c.split("--")[0];
      return !(c.includes("--") && styled(base));
    });
    expect(missing).toEqual([]);
  });
});

/** Colours come from theme tokens only (the Custom white-nav bug). */
function hardCodedColors(css: string): string[] {
  // The shared base block defines token fallbacks; skip it.
  const banner = css.indexOf("Template layout");
  const body = css.includes(BASE_MARKER) && banner !== -1 ? css.slice(banner) : css;
  const withoutFallbacks = body
    // Lines marked /* tg-allow-color: reason */ are deliberate (e.g. text on a photo).
    .split("\n")
    .filter((line) => !line.includes("tg-allow-color"))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // var(--x, #fff) fallbacks are fine
    .replace(/var\(--[\w-]+,\s*[^)]*\)/g, "var()");
  const hits = withoutFallbacks.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b(?=\s*[;!])/g);
  return hits ?? [];
}

describe.each(templates.filter((s) => usesBase(s) || s === "custom"))("theme-safe colours: %s", (slug) => {
  it("style.css has no hard-coded colours outside token definitions", () => {
    const css = read(slug, "style.css");
    // :root token blocks may define fallbacks.
    const outsideRoot = css.replace(/:root\s*\{[^}]*\}/g, "");
    expect(hardCodedColors(outsideRoot)).toEqual([]);
  });
});

describe("concurrent renders", () => {
  it("each template keeps its own block partial when rendered at the same time", async () => {
    const withBlocks = templates.filter((s) => read(s, "block.hbs").trim()).slice(0, 6);
    expect(withBlocks.length).toBeGreaterThan(1);

    const solo: Record<string, string> = {};
    for (const s of withBlocks) solo[s] = (await render(s)).html;

    // Overlap the renders: each awaits the DB mock after compiling its partial.
    dbDelay.ms = 25;
    const together = await Promise.all(withBlocks.map((s) => render(s)));
    together.forEach((r, i) => {
      // built_at in mock data is fixed at import, so output is deterministic.
      expect(r.html).toBe(solo[withBlocks[i]]);
    });
  });
});

describe("preview route input", () => {
  it("rejects unknown templates", async () => {
    const { status } = await render("does-not-exist");
    expect(status).toBe(404);
  });

  it("rejects path traversal in the template name", async () => {
    const { status } = await render("..%2F..%2Fsrc");
    expect(status).not.toBe(200);
  });
});
