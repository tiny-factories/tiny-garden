import { describe, expect, it } from "vitest";
import { dayKeys, summarizeAiUsage, summarizeDbActivity, type AiUsageRow } from "./admin-usage";

const now = new Date("2026-12-21T12:00:00Z");
const row = (over: Partial<AiUsageRow>): AiUsageRow => ({
  createdAt: new Date("2026-12-21T10:00:00Z"),
  userId: "u1",
  exempt: false,
  model: "claude-sonnet-5-5",
  status: "ok",
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 3000,
  cacheWriteTokens: 0,
  costMicros: 7_300,
  durationMs: 10_000,
  ...over,
});

describe("dayKeys", () => {
  it("lists UTC days oldest first, ending today", () => {
    expect(dayKeys(3, now)).toEqual(["2026-12-19", "2026-12-20", "2026-12-21"]);
  });
});

describe("summarizeAiUsage", () => {
  it("totals cost, tokens and outcomes", () => {
    const s = summarizeAiUsage(
      [
        row({}),
        row({ userId: "u2", status: "error", costMicros: 2_700, durationMs: 4_000 }),
        // Before tracking: counted as a request, but no tokens or cost.
        row({ status: null, inputTokens: null, outputTokens: null, cacheReadTokens: null, costMicros: null, durationMs: null }),
      ],
      7,
      now
    );
    expect(s.requests).toBe(3);
    expect(s.succeeded).toBe(1);
    expect(s.failed).toBe(1);
    expect(s.untracked).toBe(1);
    expect(s.costUsd).toBeCloseTo(0.01);
    expect(s.avgCostUsd).toBeCloseTo(0.005);
    expect(s.avgDurationMs).toBe(7_000);
    expect(s.cacheHitRate).toBeCloseTo(6000 / 8000);
  });

  it("buckets by day and ignores rows outside the window for the chart", () => {
    const s = summarizeAiUsage(
      [row({}), row({ createdAt: new Date("2026-12-19T23:59:00Z") }), row({ createdAt: new Date("2026-11-01T00:00:00Z") })],
      3,
      now
    );
    expect(s.daily.map((d) => d.requests)).toEqual([1, 0, 1]);
    expect(s.daily.at(-1)!.costUsd).toBeCloseTo(0.0073);
  });

  it("ranks users by cost and flags admins", () => {
    const s = summarizeAiUsage(
      [row({ userId: "cheap", costMicros: 100 }), row({ userId: "admin", exempt: true, costMicros: 9_000 })],
      7,
      now
    );
    expect(s.topUsers.map((u) => [u.userId, u.admin])).toEqual([
      ["admin", true],
      ["cheap", false],
    ]);
  });

  it("handles no requests", () => {
    const s = summarizeAiUsage([], 7, now);
    expect(s.requests).toBe(0);
    expect(s.cacheHitRate).toBeNull();
    expect(s.avgCostUsd).toBeNull();
    expect(s.daily).toHaveLength(7);
  });
});

describe("summarizeDbActivity", () => {
  it("converts bigint counters and computes the cache hit rate", () => {
    const since = new Date("2026-12-20T08:00:00Z");
    expect(
      summarizeDbActivity({
        blks_hit: BigInt(990),
        blks_read: BigInt(10),
        tup_inserted: BigInt(5),
        tup_updated: BigInt(7),
        tup_deleted: BigInt(1),
        xact_commit: BigInt(42),
        since,
      })
    ).toEqual({
      cacheHitRate: 0.99,
      inserted: 5,
      updated: 7,
      deleted: 1,
      commits: 42,
      since: since.toISOString(),
    });
  });

  it("reports an unknown hit rate before anything has been read", () => {
    const r = summarizeDbActivity({
      blks_hit: BigInt(0),
      blks_read: BigInt(0),
      tup_inserted: BigInt(0),
      tup_updated: BigInt(0),
      tup_deleted: BigInt(0),
      xact_commit: BigInt(0),
      since: null,
    });
    expect(r.cacheHitRate).toBeNull();
    expect(r.since).toBeNull();
  });
});
