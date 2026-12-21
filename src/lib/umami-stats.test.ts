import { describe, expect, it } from "vitest";
import { seriesByMonth, statValue, toXY, umamiOrigin } from "./umami-stats";

describe("umami-stats helpers", () => {
  it("derives the API origin from the tracking script URL", () => {
    expect(umamiOrigin("https://umami.example.com/script.js")).toBe("https://umami.example.com");
    expect(umamiOrigin(undefined)).toBe("https://cloud.umami.is");
    expect(umamiOrigin("not a url")).toBeNull();
  });

  it("reads v3 numbers and v2 { value, prev } objects", () => {
    expect(statValue(42)).toBe(42);
    expect(statValue({ value: 7, prev: 3 })).toBe(7);
    expect(statValue(undefined)).toBe(0);
    expect(statValue("12")).toBe(0);
  });

  it("normalizes metric rows and drops empty labels", () => {
    expect(toXY([{ x: "/docs", y: 5 }, { x: "", y: 1 }, { x: "/", y: { value: 2 } }])).toEqual([
      { x: "/docs", y: 5 },
      { x: "/", y: 2 },
    ]);
    expect(toXY(null)).toEqual([]);
  });

  it("buckets monthly series by UTC month, ignoring months outside the range", () => {
    const m = seriesByMonth(
      [
        { x: "2026-11-01 00:00:00", y: 3 },
        { x: "2026-12-01T00:00:00Z", y: 4 },
        { x: "2026-02-01 00:00:00", y: 9 },
      ],
      ["2026-11", "2026-12"]
    );
    expect([...m.values()]).toEqual([3, 4]);
  });
});
