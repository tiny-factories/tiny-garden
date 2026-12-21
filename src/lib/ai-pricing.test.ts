import { describe, expect, it } from "vitest";
import { estimateCostMicros, priceForModel } from "./ai-pricing";

const usage = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

describe("ai-pricing", () => {
  it("prices a million Sonnet 5.5 input tokens at $2", () => {
    expect(estimateCostMicros("claude-sonnet-5-5", usage)).toBe(2_000_000);
  });

  it("adds output and cache tokens at their own rates", () => {
    expect(
      estimateCostMicros("claude-sonnet-5-5", {
        inputTokens: 1000,
        outputTokens: 2000,
        cacheReadTokens: 10_000,
        cacheWriteTokens: 4000,
      })
    ).toBe(1000 * 2 + 2000 * 10 + 10_000 * 0.1 + 4000 * 2.5);
  });

  it("matches suffixed ids by longest prefix, not a shorter sibling", () => {
    expect(priceForModel("claude-sonnet-5-5-preview")?.cacheRead).toBe(0.1);
    expect(priceForModel("claude-sonnet-5-x")?.cacheRead).toBe(0.2);
  });

  it("returns null for unknown models", () => {
    expect(estimateCostMicros("gpt-whatever", usage)).toBeNull();
    expect(estimateCostMicros(null, usage)).toBeNull();
  });
});
