import { describe, expect, it } from "vitest";
import { parseAiThemeJson, themeToDbFields } from "./ai-site-theme";
import { DEFAULT_THEME_COLORS, DEFAULT_THEME_FONTS } from "./theme-css-tokens";

describe("parseAiThemeJson", () => {
  it("parses a well-formed model response, ignoring surrounding text", () => {
    const r = parseAiThemeJson(`Sure! {"colors":{"background":"#FFF","text":"#111","accent":"#a00","border":"#ddd"},
      "fonts":{"heading":"gf:Lora","body":"system"},"customCss":".x{color:red}","notes":"Warm."} hope that helps`);
    expect(r.colors).toEqual({ background: "#ffffff", text: "#111111", accent: "#aa0000", border: "#dddddd" });
    expect(r.fonts).toEqual({ heading: "gf:Lora", body: "system" });
    expect(r.customCss).toBe(".x{color:red}");
    expect(r.notes).toBe("Warm.");
  });

  it("falls back to defaults for junk values", () => {
    const r = parseAiThemeJson(
      JSON.stringify({ colors: { background: "red", text: 5 }, fonts: { heading: "Comic Sans" }, notes: 3 })
    );
    expect(r.colors.background).toBe(DEFAULT_THEME_COLORS.background);
    expect(r.colors.text).toBe(DEFAULT_THEME_COLORS.text);
    expect(r.fonts.heading).toBe(DEFAULT_THEME_FONTS.heading);
    expect(r.notes).toBeNull();
    expect(r.customCss).toBeNull();
  });

  it("drops CSS that uses @import", () => {
    const r = parseAiThemeJson(JSON.stringify({ customCss: "@import url(evil.css); body{}" }));
    expect(r.customCss).toBeNull();
  });

  it("caps very long CSS", () => {
    const r = parseAiThemeJson(JSON.stringify({ customCss: "a{}".repeat(30_000) }));
    expect(r.customCss!.length).toBe(48_000);
  });

  it("throws when there is no JSON at all", () => {
    expect(() => parseAiThemeJson("no json here")).toThrow();
  });
});

describe("themeToDbFields", () => {
  it("returns null for non-objects", () => {
    expect(themeToDbFields(null)).toBeNull();
    expect(themeToDbFields("x")).toBeNull();
  });
  it("serialises validated colours and fonts", () => {
    const r = themeToDbFields({
      colors: { background: "#000", text: "#fff", accent: "#f00", border: "#333" },
      fonts: { heading: 'gf:Bad"', body: "inter" },
      customCss: "  ",
    })!;
    expect(JSON.parse(r.themeColors)).toEqual({ background: "#000000", text: "#ffffff", accent: "#ff0000", border: "#333333" });
    expect(JSON.parse(r.themeFonts)).toEqual({ heading: DEFAULT_THEME_FONTS.heading, body: "inter" });
    expect(r.customCss).toBeUndefined();
  });
});
