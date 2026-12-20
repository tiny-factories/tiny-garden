import { describe, expect, it } from "vitest";
import { expandThemeHex, normalizeFontToken, parseThemeCss } from "./theme-css-tokens";
import { fontFamilyCSS, googleFontsURL } from "./fonts";

describe("expandThemeHex", () => {
  it.each([
    ["#fff", "#ffffff"],
    ["ABC", "#aabbcc"],
    ["#1A2b3C", "#1a2b3c"],
    ["  #000000 ", "#000000"],
  ])("%s → %s", (input, out) => expect(expandThemeHex(input)).toBe(out));

  it.each(["", "#ff", "#ggg", "red", "#12345", "#1234567", "url(x)"])("rejects %j", (input) =>
    expect(expandThemeHex(input)).toBeNull()
  );
});

describe("normalizeFontToken", () => {
  it("accepts built-ins case-insensitively", () => {
    expect(normalizeFontToken("System")).toBe("system");
    expect(normalizeFontToken("GEORGIA")).toBe("georgia");
  });
  it("canonicalises Google Font names", () => {
    expect(normalizeFontToken("gf:playfair display")).toBe("gf:Playfair Display");
    expect(normalizeFontToken("Lora")).toBe("gf:Lora");
  });
  it("allows unlisted but safe Google Font names", () => {
    expect(normalizeFontToken("gf:Some Font 2")).toBe("gf:Some Font 2");
  });
  it("rejects names that could break out of CSS", () => {
    expect(normalizeFontToken('gf:Evil"; } body { display:none')).toBeNull();
    expect(normalizeFontToken("gf:</style><script>")).toBeNull();
    expect(normalizeFontToken("gf:")).toBeNull();
    expect(normalizeFontToken("comic sans")).toBeNull();
  });
});

describe("parseThemeCss", () => {
  it("reads a full theme block", () => {
    const r = parseThemeCss(`:root {
      --color-bg: #fff; --color-text: #111; --color-accent: #f00; --color-border: #eee;
      --font-heading: gf:Lora; --font-body: inter;
    }`);
    expect(r).toEqual({
      ok: true,
      colors: { background: "#ffffff", text: "#111111", accent: "#ff0000", border: "#eeeeee" },
      fonts: { heading: "gf:Lora", body: "inter" },
    });
  });
  it("explains what's missing", () => {
    const r = parseThemeCss(":root { --color-bg: #fff; }");
    expect(r.ok).toBe(false);
  });
});

describe("fonts", () => {
  it("builds font-family stacks", () => {
    expect(fontFamilyCSS("gf:Lora")).toBe('"Lora", sans-serif');
    expect(fontFamilyCSS("georgia")).toContain("Georgia");
    expect(fontFamilyCSS("unknown")).toBe(fontFamilyCSS("system"));
  });
  it("only requests Google Fonts that are used", () => {
    expect(googleFontsURL(["system", "inter"])).toBeNull();
    const url = googleFontsURL(["gf:Playfair Display", "system"])!;
    expect(url).toContain("family=Playfair%20Display");
    expect(url).toContain("display=swap");
  });
});
