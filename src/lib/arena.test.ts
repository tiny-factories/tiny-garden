import { describe, expect, it } from "vitest";
import { arenaPlainText } from "./arena";

describe("arenaPlainText", () => {
  it("passes v2 strings through", () => {
    expect(arenaPlainText("hello")).toBe("hello");
  });
  it("reads plain text from v3 MarkdownContent", () => {
    expect(arenaPlainText({ plain: "p", markdown: "**m**", html: "<b>h</b>" })).toBe("p");
  });
  it("falls back to markdown when plain is missing", () => {
    expect(arenaPlainText({ markdown: "m" })).toBe("m");
  });
  it("never returns [object Object] or null", () => {
    expect(arenaPlainText({ html: "<p>x</p>" })).toBe("");
    expect(arenaPlainText(null)).toBe("");
    expect(arenaPlainText(undefined)).toBe("");
    expect(arenaPlainText(42)).toBe("");
  });
});
