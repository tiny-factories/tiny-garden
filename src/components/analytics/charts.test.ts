import { describe, expect, it } from "vitest";
import { monthLabel, niceMax } from "./charts";

describe("chart helpers", () => {
  it("rounds axis maxima to clean numbers", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(8);
    expect(niceMax(130)).toBe(150);
    expect(niceMax(107)).toBe(150);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0.032)).toBeCloseTo(0.04);
    expect(niceMax(2400)).toBe(2500);
  });

  it("labels months", () => {
    expect(monthLabel("2026-03")).toBe("Mar");
    expect(monthLabel("2026-12", true)).toBe("Dec 2026");
  });
});
