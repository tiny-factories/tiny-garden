import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";

/** In-memory stand-in for the AiThemeRequest table. */
const rows: { userId: string; createdAt: Date }[] = [];
const db = {
  aiThemeRequest: {
    count: vi.fn(async ({ where }: { where: { userId: string; createdAt: { gte: Date } } }) =>
      rows.filter((r) => r.userId === where.userId && r.createdAt >= where.createdAt.gte).length
    ),
    findMany: vi.fn(async ({ where }: { where: { userId: string; createdAt: { gte: Date } } }) =>
      rows
        .filter((r) => r.userId === where.userId && r.createdAt >= where.createdAt.gte)
        .sort((a, b) => +a.createdAt - +b.createdAt)
    ),
    create: vi.fn(async ({ data }: { data: { userId: string } }) => {
      rows.push({ userId: data.userId, createdAt: new Date() });
      return {};
    }),
  },
};
vi.mock("./db", () => ({ prisma: db }));

const { claimAiThemeRequest, getAiThemeUsage, getDailyAiThemeLimit } = await import("./ai-theme-limits");

const free = { userId: "u1", plan: "free", isAdmin: false, isFriend: false };
const NOON = new Date("2026-12-19T12:00:00.000Z");

beforeEach(() => {
  rows.length = 0;
  vi.useFakeTimers();
  vi.setSystemTime(NOON);
});
afterEach(() => vi.useRealTimers());

/** Claim n requests, spaced out so the burst limit doesn't trigger. */
async function claimSpaced(n: number, input = free) {
  for (let i = 0; i < n; i++) {
    const r = await claimAiThemeRequest(input);
    expect(r.allowed).toBe(true);
    vi.advanceTimersByTime(61_000);
  }
}

describe("getDailyAiThemeLimit", () => {
  it("scales by plan; friends get at least pro", () => {
    expect(getDailyAiThemeLimit("free", false)).toBe(10);
    expect(getDailyAiThemeLimit("pro", false)).toBe(60);
    expect(getDailyAiThemeLimit("studio", false)).toBe(150);
    expect(getDailyAiThemeLimit("free", true)).toBe(60);
    expect(getDailyAiThemeLimit("studio", true)).toBe(150);
    expect(getDailyAiThemeLimit("mystery", false)).toBe(10);
  });
});

describe("claimAiThemeRequest", () => {
  it("lets admins through without touching the database", async () => {
    const r = await claimAiThemeRequest({ ...free, isAdmin: true });
    expect(r).toEqual({ allowed: true, usage: null });
    expect(db.aiThemeRequest.create).not.toHaveBeenCalled();
  });

  it("records each request and reports usage", async () => {
    const r = await claimAiThemeRequest(free);
    expect(r).toEqual({ allowed: true, usage: { used: 1, limit: 10 } });
    expect(rows).toHaveLength(1);
  });

  it("stops at the daily limit with retry-after until UTC midnight", async () => {
    await claimSpaced(10);
    const r = await claimAiThemeRequest(free);
    expect(r.allowed).toBe(false);
    if (r.allowed) return;
    expect(r.status).toBe(429);
    expect(r.code).toBe("ai_quota_exceeded");
    expect(r.message).toMatch(/Upgrade/);
    const midnight = Date.UTC(2026, 11, 20);
    expect(r.retryAfterSeconds).toBe(Math.ceil((midnight - Date.now()) / 1000));
    expect(rows).toHaveLength(10); // refused requests aren't recorded
  });

  it("resets at midnight UTC", async () => {
    await claimSpaced(10);
    vi.setSystemTime(new Date("2026-12-20T00:00:01.000Z"));
    expect((await claimAiThemeRequest(free)).allowed).toBe(true);
  });

  it("enforces the burst limit of 5 per minute", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await claimAiThemeRequest(free)).allowed).toBe(true);
      vi.advanceTimersByTime(1_000);
    }
    const r = await claimAiThemeRequest(free);
    expect(r.allowed).toBe(false);
    if (r.allowed) return;
    expect(r.code).toBe("ai_rate_limited");
    // Oldest of the 5 was 5s ago, so the window frees up in 55s.
    expect(r.retryAfterSeconds).toBe(55);
    vi.advanceTimersByTime(56_000);
    expect((await claimAiThemeRequest(free)).allowed).toBe(true);
  });

  it("counts users separately", async () => {
    await claimSpaced(10);
    expect((await claimAiThemeRequest({ ...free, userId: "u2" })).allowed).toBe(true);
  });

  it("fails closed when the table is missing (migration not applied)", async () => {
    const err = new Prisma.PrismaClientKnownRequestError("missing", { code: "P2021", clientVersion: "x" });
    db.aiThemeRequest.count.mockRejectedValueOnce(err);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await claimAiThemeRequest(free);
    expect(r).toMatchObject({ allowed: false, status: 503, code: "ai_limits_unavailable" });
    expect(spy.mock.calls[0]![0]).toMatch(/migrate deploy/);
    spy.mockRestore();
  });
});

describe("getAiThemeUsage", () => {
  it("is null for admins and counts today's requests for others", async () => {
    expect(await getAiThemeUsage({ ...free, isAdmin: true })).toBeNull();
    await claimSpaced(3);
    expect(await getAiThemeUsage(free)).toEqual({ used: 3, limit: 10 });
  });
});
