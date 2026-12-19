import { describe, expect, it } from "vitest";
import { buildThemeGuide, parseThemeFile } from "./theme-file";

const THEME = {
  colors: { background: "#101418", text: "#e8e2d0", accent: "#d4a24c", border: "#333333" },
  fonts: { heading: "gf:Fraunces", body: "system" },
  customCss: ".a { color: var(--color-accent); }",
  notes: "Night reading room.",
};

describe("buildThemeGuide", () => {
  it("includes the theme block, fonts and template source", async () => {
    const md = await buildThemeGuide({ templateSlug: "blog", theme: THEME, siteUrl: "https://tiny.garden/" });
    expect(md).toMatch(/^# tiny\.garden theme: /);
    expect(md).toContain('"template": "blog"');
    expect(md).toContain("gf:Fraunces");
    expect(md).toContain("### index.hbs");
    expect(md).toContain("### style.css");
    expect(md).toContain("https://tiny.garden/templates");
  });

  it("round-trips: download → upload gives the same theme", async () => {
    const md = await buildThemeGuide({ templateSlug: "custom", theme: THEME });
    const parsed = parseThemeFile(md, "theme.md");
    expect(parsed).toEqual({ ...THEME, template: "custom" });
  });

  it("uses the default theme when none is given", async () => {
    const parsed = parseThemeFile(await buildThemeGuide({ templateSlug: "blog" }), "t.md");
    expect(parsed.template).toBe("blog");
    expect(parsed.customCss).toBeNull();
  });

  it("survives template source that contains backtick fences", async () => {
    // Every template's CSS/HBS is embedded; the theme block must still be found first.
    const md = await buildThemeGuide({ templateSlug: "custom", theme: { ...THEME, customCss: "/* ``` */ .x{}" } });
    expect(parseThemeFile(md, "t.md").customCss).toBe("/* ``` */ .x{}");
  });
});

describe("parseThemeFile", () => {
  it("reads a bare JSON theme", () => {
    const r = parseThemeFile(JSON.stringify({ ...THEME, template: "gallery" }), "theme.json");
    expect(r.colors).toEqual(THEME.colors);
    expect(r.template).toBe("gallery");
  });

  it("reads a json block from hand-written Markdown", () => {
    const md = "# My theme\n\nSome words.\n\n```json\n" + JSON.stringify({ colors: THEME.colors }) + "\n```\n";
    expect(parseThemeFile(md, "notes.md").colors).toEqual(THEME.colors);
  });

  it("turns a CSS file into customCss and picks up colour tokens", () => {
    const css = ":root { --color-bg: #000; --color-text: #fafafa; }\nbody { letter-spacing: .01em }";
    const r = parseThemeFile(css, "site.css");
    expect(r.customCss).toBe(css);
    expect(r.colors.background).toBe("#000000");
    expect(r.colors.text).toBe("#fafafa");
    expect(r.template).toBeNull();
    expect(r.notes).toContain("site.css");
  });

  it("ignores unsafe template names", () => {
    const r = parseThemeFile(JSON.stringify({ colors: THEME.colors, template: "../../etc" }), "t.json");
    expect(r.template).toBeNull();
  });

  it("drops @import from uploaded CSS", () => {
    expect(parseThemeFile("@import url(x.css);", "x.css").customCss).toBeNull();
  });

  it.each([
    ["# nothing", "x.md", /Couldn't find a theme/],
    ["{bad", "x.json", /isn't valid JSON/],
    ['{"foo":1}', "x.json", /doesn't look like a theme/],
    ["x".repeat(200_001), "x.md", /too large/],
  ])("explains bad uploads (%#)", (text, name, msg) => {
    expect(() => parseThemeFile(text, name)).toThrow(msg);
  });
});
