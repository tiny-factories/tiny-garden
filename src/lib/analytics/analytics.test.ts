import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import { monthDays, monthKeys, cumulative, countByMonth } from "./months";
import { growthByMonth, monthlyCosts, storedByMonth } from "./index";
import { onlyCustomers, summarizeStripe } from "./stripe-revenue";
import { storageCost } from "./cost-rates";

const now = new Date("2026-12-21T12:00:00Z");

describe("months", () => {
  it("lists every month from launch to now", () => {
    const keys = monthKeys("2026-03", now);
    expect(keys[0]).toBe("2026-03");
    expect(keys.at(-1)).toBe("2026-12");
    expect(keys).toHaveLength(10);
    expect(monthKeys("2025-11", new Date("2026-02-01T00:00:00Z"))).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  it("knows how much of the current month has passed", () => {
    expect(monthDays("2026-12", now)).toEqual({ days: 31, elapsed: 21 });
    expect(monthDays("2026-11", now)).toEqual({ days: 30, elapsed: 30 });
  });

  it("counts and accumulates by month", () => {
    const per = countByMonth(
      [new Date("2026-11-02"), new Date("2026-12-01"), new Date("2026-12-09")],
      (d) => d,
      ["2026-11", "2026-12"],
    );
    expect([...per.values()]).toEqual([1, 2]);
    expect([...cumulative(per, 5).values()]).toEqual([6, 8]);
  });
});

describe("growthByMonth", () => {
  it("counts new and running totals, including anything before the first month", () => {
    const g = growthByMonth(
      [new Date("2026-01-01"), new Date("2026-11-05"), new Date("2026-12-01")],
      [new Date("2026-12-02")],
      ["2026-11", "2026-12"],
    );
    expect(g).toEqual([
      { month: "2026-11", newUsers: 1, newSites: 0, users: 2, sites: 0 },
      { month: "2026-12", newUsers: 1, newSites: 1, users: 3, sites: 1 },
    ]);
  });
});

describe("storedByMonth", () => {
  it("turns upload months into a running total", () => {
    expect(
      storedByMonth(
        [
          { month: "2026-02", bytes: 10 },
          { month: "2026-11", bytes: 5 },
          { month: "2026-12", bytes: 1 },
        ],
        ["2026-11", "2026-12"],
      ),
    ).toEqual([
      { month: "2026-11", addedBytes: 5, storedBytes: 15 },
      { month: "2026-12", addedBytes: 1, storedBytes: 16 },
    ]);
  });
});

describe("monthlyCosts", () => {
  const keys = ["2026-11", "2026-12"];

  it("prices storage pro rata, preferring snapshots over the estimate", () => {
    const m = monthlyCosts({
      keys,
      aiByMonth: new Map([["2026-12", 0.5]]),
      snapshots: [
        { day: "2026-12-20", dbBytes: 1e9, blobBytes: 10e9 },
        { day: "2026-12-21", dbBytes: 1e9, blobBytes: 30e9 },
      ],
      storedByMonth: new Map([
        ["2026-11", 10e9],
        ["2026-12", 99e9],
      ]),
      currentDbBytes: 2e9,
      revenueByMonth: new Map([["2026-12", 8]]),
      now,
    });
    // November: estimate, full month, no database size known.
    expect(m[0].storageBasis).toBe("approximate");
    expect(m[0].blobUsd).toBeCloseTo(10 * 0.023);
    expect(m[0].postgresUsd).toBeNull();
    expect(m[0].revenue).toBe(0);
    // December: snapshot average (20 GB) for 21 of 31 days.
    expect(m[1].storageBasis).toBe("snapshots");
    expect(m[1].blobUsd).toBeCloseTo(20 * 0.023 * (21 / 31));
    expect(m[1].postgresUsd).toBeCloseTo(1 * 0.35 * (21 / 31));
    expect(m[1].totalUsd).toBeCloseTo(0.5 + m[1].blobUsd! + m[1].postgresUsd!);
    expect(m[1].revenue).toBe(8);
  });

  it("uses the current database size for this month when there are no snapshots", () => {
    const m = monthlyCosts({
      keys,
      aiByMonth: new Map(),
      snapshots: [],
      storedByMonth: null,
      currentDbBytes: 1e9,
      revenueByMonth: null,
      now,
    });
    expect(m[0].blobUsd).toBeNull();
    expect(m[0].storageBasis).toBe("none");
    expect(m[1].postgresUsd).toBeCloseTo(storageCost(1e9, 0.35, 21, 31));
    expect(m[1].revenue).toBeNull();
  });
});

describe("summarizeStripe", () => {
  const ts = (iso: string) => Date.parse(iso) / 1000;
  const sub = (created: string, ended: string | null, status = "active") => ({
    created: ts(created),
    ended_at: ended ? ts(ended) : null,
    status,
    items: {
      data: [
        {
          price: { unit_amount: 500, recurring: { interval: "month" } },
          quantity: 1,
        },
      ],
    },
  });

  it("totals revenue net of refunds and counts subscribers at each month end", () => {
    const s = summarizeStripe(
      [
        {
          created: ts("2026-11-10T00:00:00Z"),
          amount: 500,
          amount_refunded: 0,
          status: "succeeded",
          currency: "usd",
        },
        {
          created: ts("2026-12-10T00:00:00Z"),
          amount: 500,
          amount_refunded: 200,
          status: "succeeded",
          currency: "usd",
        },
        {
          created: ts("2026-12-11T00:00:00Z"),
          amount: 500,
          amount_refunded: 0,
          status: "failed",
          currency: "usd",
        },
      ],
      [
        sub("2026-11-10T00:00:00Z", null),
        sub("2026-10-01T00:00:00Z", "2026-11-15T00:00:00Z", "canceled"),
      ],
      now,
    );
    const byMonth = Object.fromEntries(s.months.map((m) => [m.month, m]));
    expect(byMonth["2026-11"].revenue).toBe(5);
    expect(byMonth["2026-12"].revenue).toBe(3);
    expect(byMonth["2026-10"].proSubscribers).toBe(1);
    expect(byMonth["2026-11"].proSubscribers).toBe(1);
    expect(byMonth["2026-12"].proSubscribers).toBe(1);
    expect(s.mrr).toBe(5);
    expect(s.activeSubscriptions).toBe(1);
  });
});

describe("onlyCustomers", () => {
  it("keeps only tiny.garden customers (the Stripe account is shared)", () => {
    const items = [
      { customer: "cus_tg" },
      { customer: { id: "cus_tg" } },
      { customer: "cus_other" },
      { customer: null },
    ];
    expect(onlyCustomers(items, new Set(["cus_tg"]))).toHaveLength(2);
  });
});
