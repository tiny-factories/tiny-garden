import { unstable_cache } from "next/cache";
import { LAUNCH_MONTH, monthKeys, monthStart } from "@/lib/analytics/months";

/**
 * Read-only traffic stats from tiny.garden's Umami (self-hosted, v3) for Admin → Analytics.
 * Auth: UMAMI_API_KEY (Bearer), or UMAMI_USERNAME / UMAMI_PASSWORD via /api/auth/login.
 * The instance and website come from the same NEXT_PUBLIC_UMAMI_* vars as the tracking script.
 */

type XY = { x: string; y: number };

/** Umami's API origin, derived from the tracking-script URL (e.g. https://umami.example.com/script.js). */
export function umamiOrigin(scriptUrl: string | undefined): string | null {
  try {
    return new URL(scriptUrl || "https://cloud.umami.is/script.js").origin;
  } catch {
    return null;
  }
}

/** Stats values are plain numbers in v3 and `{ value, prev }` objects in v2; accept both. */
export function statValue(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && "value" in v) return statValue((v as { value: unknown }).value);
  return 0;
}

export function toXY(raw: unknown): XY[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => ({ x: String((r as { x?: unknown })?.x ?? ""), y: statValue((r as { y?: unknown })?.y) }))
    .filter((r) => r.x);
}

let cachedToken: { origin: string; token: string } | null = null;

async function authHeader(origin: string, forceLogin = false): Promise<string> {
  if (process.env.UMAMI_API_KEY) return `Bearer ${process.env.UMAMI_API_KEY}`;
  if (!forceLogin && cachedToken?.origin === origin) return `Bearer ${cachedToken.token}`;
  const res = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: process.env.UMAMI_USERNAME,
      password: process.env.UMAMI_PASSWORD,
    }),
  });
  if (res.status === 401) {
    throw new Error("Umami rejected UMAMI_USERNAME / UMAMI_PASSWORD. Check they match a user in Umami.");
  }
  if (!res.ok) throw new Error(`Umami login failed (${res.status})`);
  const body = (await res.json()) as { token?: string; requiresTwoFactor?: boolean };
  if (!body.token) {
    throw new Error(
      body.requiresTwoFactor
        ? "Umami account has two-factor auth; use UMAMI_API_KEY or a separate view-only user"
        : "Umami login returned no token"
    );
  }
  cachedToken = { origin, token: body.token };
  return `Bearer ${body.token}`;
}

async function umamiGet(origin: string, path: string, params: Record<string, string>): Promise<unknown> {
  const url = `${origin}/api${path}?${new URLSearchParams(params)}`;
  let res = await fetch(url, { headers: { Authorization: await authHeader(origin), Accept: "application/json" } });
  if (res.status === 401 && !process.env.UMAMI_API_KEY) {
    // Login tokens expire; log in again once.
    res = await fetch(url, {
      headers: { Authorization: await authHeader(origin, true), Accept: "application/json" },
    });
  }
  if (!res.ok) throw new Error(`Umami ${path.split("/").pop()} returned ${res.status}`);
  return res.json();
}

export type UmamiTraffic =
  | { configured: false; reason: string }
  | { configured: true; error: string; dashboardUrl: string }
  | {
      configured: true;
      dashboardUrl: string;
      /** Every month since launch; the last one is the month so far. */
      months: { month: string; pageviews: number; visitors: number }[];
      thisMonth: UmamiPeriod;
      lastMonth: UmamiPeriod;
      /** Last 30 days. */
      topPages: XY[];
      topReferrers: XY[];
      events: XY[];
    };

export type UmamiPeriod = {
  visitors: number;
  visits: number;
  pageviews: number;
  bounceRate: number | null;
  avgVisitSeconds: number | null;
};

/** Fold Umami's `{x: "2026-12-01 00:00:00" | ISO, y}` series into "YYYY-MM" buckets. */
export function seriesByMonth(series: XY[], keys: string[]): Map<string, number> {
  const out = new Map(keys.map((k) => [k, 0]));
  for (const p of series) {
    const k = p.x.slice(0, 7);
    if (out.has(k)) out.set(k, out.get(k)! + p.y);
  }
  return out;
}

function period(stats: Record<string, unknown>): UmamiPeriod {
  const visits = statValue(stats.visits);
  return {
    visitors: statValue(stats.visitors),
    visits,
    pageviews: statValue(stats.pageviews),
    bounceRate: visits ? statValue(stats.bounces) / visits : null,
    avgVisitSeconds: visits ? statValue(stats.totaltime) / visits : null,
  };
}

const loadTraffic = unstable_cache(
  async (origin: string, websiteId: string, monthKey: string): Promise<UmamiTraffic> => {
    const now = Date.now();
    const keys = monthKeys(LAUNCH_MONTH);
    const base = `/websites/${encodeURIComponent(websiteId)}`;
    const span = (start: number, end: number) => ({ startAt: String(start), endAt: String(end) });
    const thisStart = monthStart(monthKey).getTime();
    const lastStart = monthStart(keys[keys.length - 2] ?? monthKey).getTime();
    const last30 = span(now - 30 * 86_400_000, now);
    const metrics = (type: string, limit: number) =>
      umamiGet(origin, `${base}/metrics`, { ...last30, type, limit: String(limit) }).then(toXY);

    const [series, thisStats, lastStats, pages, referrers, events] = await Promise.all([
      umamiGet(origin, `${base}/pageviews`, {
        ...span(monthStart(LAUNCH_MONTH).getTime(), now),
        unit: "month",
        timezone: "UTC",
      }) as Promise<{ pageviews?: unknown; sessions?: unknown }>,
      umamiGet(origin, `${base}/stats`, span(thisStart, now)) as Promise<Record<string, unknown>>,
      umamiGet(origin, `${base}/stats`, span(lastStart, thisStart - 1)) as Promise<Record<string, unknown>>,
      // v3 calls page metrics "path"; v2 called them "url".
      metrics("path", 10).catch(() => metrics("url", 10)),
      metrics("referrer", 10),
      metrics("event", 30),
    ]);

    const pv = seriesByMonth(toXY(series.pageviews), keys);
    const vs = seriesByMonth(toXY(series.sessions), keys);
    return {
      configured: true,
      dashboardUrl: `${origin}/websites/${websiteId}`,
      months: keys.map((month) => ({ month, pageviews: pv.get(month) ?? 0, visitors: vs.get(month) ?? 0 })),
      thisMonth: period(thisStats),
      lastMonth: period(lastStats),
      topPages: pages,
      topReferrers: referrers,
      events,
    };
  },
  ["admin-umami-traffic"],
  { revalidate: 900 }
);

/** Monthly traffic since launch from Umami, cached for 15 minutes. */
export async function getUmamiTraffic(): Promise<UmamiTraffic> {
  const websiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  const origin = umamiOrigin(process.env.NEXT_PUBLIC_UMAMI_URL);
  if (!websiteId || !origin) return { configured: false, reason: "Umami tracking isn't set up." };
  if (!process.env.UMAMI_API_KEY && !(process.env.UMAMI_USERNAME && process.env.UMAMI_PASSWORD)) {
    return {
      configured: false,
      reason: "Add UMAMI_USERNAME and UMAMI_PASSWORD (a view-only Umami user) to Vercel.",
    };
  }
  try {
    // Errors throw out of the cached function, so a failure isn't cached.
    return await loadTraffic(origin, websiteId, monthKeys(LAUNCH_MONTH).at(-1)!);
  } catch (e) {
    return {
      configured: true,
      error: e instanceof Error ? e.message : "Umami request failed",
      dashboardUrl: `${origin}/websites/${websiteId}`,
    };
  }
}
