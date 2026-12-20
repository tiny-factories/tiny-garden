import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = { last: null as Date | null, today: 0 };
vi.mock("./db", () => ({
  prisma: {
    buildRequest: {
      findFirst: vi.fn(async () => (state.last ? { createdAt: state.last } : null)),
      count: vi.fn(async () => state.today),
    },
  },
}));

const { canRequestBuild, getDailyBuildLimit } = await import("./build-limits");
const input = { siteId: "s1", userId: "u1", plan: "free", bypassLimits: false };
const NOW = new Date("2026-12-19T12:00:00.000Z");

beforeEach(() => {
  state.last = null;
  state.today = 0;
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("build limits", () => {
  it("has per-plan daily limits with a free fallback", () => {
    expect(getDailyBuildLimit("free")).toBe(10);
    expect(getDailyBuildLimit("pro")).toBe(100);
    expect(getDailyBuildLimit("unknown")).toBe(10);
  });

  it("allows a first build", async () => {
    expect(await canRequestBuild(input)).toEqual({ allowed: true });
  });

  it("bypass skips every check", async () => {
    state.today = 999;
    state.last = NOW;
    expect(await canRequestBuild({ ...input, bypassLimits: true })).toEqual({ allowed: true });
  });

  it("enforces the 5-minute per-site cooldown", async () => {
    state.last = new Date(NOW.getTime() - 60_000);
    const r = await canRequestBuild(input);
    expect(r).toMatchObject({ allowed: false, code: "build_cooldown", details: { retryAfterSeconds: 240 } });
    state.last = new Date(NOW.getTime() - 301_000);
    expect((await canRequestBuild(input)).allowed).toBe(true);
  });

  it("enforces the daily quota", async () => {
    state.today = 10;
    expect(await canRequestBuild(input)).toMatchObject({
      allowed: false,
      code: "build_quota_exceeded",
      details: { limit: 10, used: 10 },
    });
    expect((await canRequestBuild({ ...input, plan: "pro" })).allowed).toBe(true);
  });
});
