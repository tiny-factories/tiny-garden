import { unstable_cache } from "next/cache";
import { dayKeys } from "@/lib/admin-usage";

/**
 * Read-only traffic stats from tiny.garden's Umami (self-hosted, v3) for Admin → Usage.
 * Auth: UMAMI_API_KEY (Bearer), or UMAMI_USERNAME / UMAMI_PASSWORD via /api/auth/login.
 * The instance and website come from the same NEXT_PUBLIC_UMAMI_* vars as the tracking script.
 */

type XY = { x: string; y: number };

export type UmamiOverview =
  | { configured: false; reason: string }
  | { configured: true; error: string; dashboardUrl: string }
  | {
      configured: true;
      dashboardUrl: string;
      visitors: number;
      visits: number;
      pageviews: number;
      bounceRate: number | null;
      avgVisitSeconds: number | null;
      daily: { date: string; pageviews: number; visitors: number }[];
      topPages: XY[];
      topReferrers: XY[];
      events: XY[];
    };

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

/** Fold Umami's `{x: "2026-12-20 00:00:00" | ISO, y}` series into our fixed UTC day buckets. */
export function seriesByDay(series: XY[], keys: string[]): Map<string, number> {
  const out = new Map(keys.map((k) => [k, 0]));
  for (const p of series) {
    const k = p.x.slice(0, 10);
    if (out.has(k)) out.set(k, out.get(k)! + p.y);
  }
  return out;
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

const loadOverview = unstable_cache(
  async (origin: string, websiteId: string, days: number): Promise<UmamiOverview> => {
    const endAt = Date.now();
    const startAt = endAt - days * 24 * 60 * 60 * 1000;
    const range = { startAt: String(startAt), endAt: String(endAt) };
    const base = `/websites/${encodeURIComponent(websiteId)}`;
    const metrics = (type: string, limit: number) =>
      umamiGet(origin, `${base}/metrics`, { ...range, type, limit: String(limit) }).then(toXY);

    const [stats, series, pages, referrers, events] = await Promise.all([
      umamiGet(origin, `${base}/stats`, range) as Promise<Record<string, unknown>>,
      umamiGet(origin, `${base}/pageviews`, { ...range, unit: "day", timezone: "UTC" }) as Promise<{
        pageviews?: unknown;
        sessions?: unknown;
      }>,
      // v3 calls page metrics "path"; v2 called them "url".
      metrics("path", 10).catch(() => metrics("url", 10)),
      metrics("referrer", 10),
      metrics("event", 30),
    ]);

    const visits = statValue(stats.visits);
    const keys = dayKeys(days);
    const pv = seriesByDay(toXY(series.pageviews), keys);
    const vs = seriesByDay(toXY(series.sessions), keys);
    return {
      configured: true,
      dashboardUrl: `${origin}/websites/${websiteId}`,
      visitors: statValue(stats.visitors),
      visits,
      pageviews: statValue(stats.pageviews),
      bounceRate: visits ? statValue(stats.bounces) / visits : null,
      avgVisitSeconds: visits ? statValue(stats.totaltime) / visits : null,
      daily: keys.map((date) => ({ date, pageviews: pv.get(date) ?? 0, visitors: vs.get(date) ?? 0 })),
      topPages: pages,
      topReferrers: referrers,
      events,
    };
  },
  ["admin-umami-overview"],
  { revalidate: 600 }
);

export async function getUmamiOverview(days: number): Promise<UmamiOverview> {
  const websiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  const origin = umamiOrigin(process.env.NEXT_PUBLIC_UMAMI_URL);
  if (!websiteId || !origin) return { configured: false, reason: "Umami tracking isn't set up." };
  if (!process.env.UMAMI_API_KEY && !(process.env.UMAMI_USERNAME && process.env.UMAMI_PASSWORD)) {
    return {
      configured: false,
      reason: "Add UMAMI_API_KEY (or UMAMI_USERNAME and UMAMI_PASSWORD for a view-only user) to Vercel.",
    };
  }
  try {
    // Errors throw out of the cached function, so a failure isn't cached for 10 minutes.
    return await loadOverview(origin, websiteId, days);
  } catch (e) {
    return {
      configured: true,
      error: e instanceof Error ? e.message : "Umami request failed",
      dashboardUrl: `${origin}/websites/${websiteId}`,
    };
  }
}
