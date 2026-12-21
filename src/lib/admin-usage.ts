import { prisma } from "@/lib/db";

/** Day buckets (UTC, YYYY-MM-DD) for the last `days` days, oldest first. */
export function dayKeys(days: number, now = new Date()): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

export type AiUsageRow = {
  createdAt: Date;
  userId: string;
  exempt: boolean;
  model: string | null;
  status: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  costMicros: number | null;
  durationMs: number | null;
};

export type AiUsageSummary = {
  requests: number;
  succeeded: number;
  failed: number;
  /** Requests with no usage recorded (before tracking began, or still running / lost). */
  untracked: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Share of prompt tokens served from cache (0–1), or null with no tracked requests. */
  cacheHitRate: number | null;
  avgDurationMs: number | null;
  avgCostUsd: number | null;
  daily: { date: string; requests: number; costUsd: number }[];
  byModel: { model: string; requests: number; costUsd: number }[];
  topUsers: { userId: string; requests: number; costUsd: number; admin: boolean }[];
};

/** Pure aggregation over AiThemeRequest rows (tested without a database). */
export function summarizeAiUsage(rows: AiUsageRow[], days: number, now = new Date()): AiUsageSummary {
  const daily = new Map(dayKeys(days, now).map((k) => [k, { requests: 0, costMicros: 0 }]));
  const byModel = new Map<string, { requests: number; costMicros: number }>();
  const byUser = new Map<string, { requests: number; costMicros: number; admin: boolean }>();
  let succeeded = 0;
  let failed = 0;
  let untracked = 0;
  let costMicros = 0;
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let durationSum = 0;
  let durationCount = 0;
  let costed = 0;

  for (const r of rows) {
    const cost = r.costMicros ?? 0;
    if (r.status === "ok") succeeded++;
    else if (r.status === "error") failed++;
    if (r.inputTokens == null) untracked++;
    else costed++;

    costMicros += cost;
    input += r.inputTokens ?? 0;
    output += r.outputTokens ?? 0;
    cacheRead += r.cacheReadTokens ?? 0;
    cacheWrite += r.cacheWriteTokens ?? 0;
    if (r.durationMs != null) {
      durationSum += r.durationMs;
      durationCount++;
    }

    const day = daily.get(r.createdAt.toISOString().slice(0, 10));
    if (day) {
      day.requests++;
      day.costMicros += cost;
    }
    const m = byModel.get(r.model ?? "unknown") ?? { requests: 0, costMicros: 0 };
    m.requests++;
    m.costMicros += cost;
    byModel.set(r.model ?? "unknown", m);

    const u = byUser.get(r.userId) ?? { requests: 0, costMicros: 0, admin: false };
    u.requests++;
    u.costMicros += cost;
    u.admin ||= r.exempt;
    byUser.set(r.userId, u);
  }

  const usd = (micros: number) => micros / 1_000_000;
  const promptTokens = input + cacheRead + cacheWrite;
  return {
    requests: rows.length,
    succeeded,
    failed,
    untracked,
    costUsd: usd(costMicros),
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    cacheHitRate: promptTokens > 0 ? cacheRead / promptTokens : null,
    avgDurationMs: durationCount ? Math.round(durationSum / durationCount) : null,
    avgCostUsd: costed ? usd(costMicros) / costed : null,
    daily: [...daily.entries()].map(([date, d]) => ({
      date,
      requests: d.requests,
      costUsd: usd(d.costMicros),
    })),
    byModel: [...byModel.entries()]
      .map(([model, d]) => ({ model, requests: d.requests, costUsd: usd(d.costMicros) }))
      .sort((a, b) => b.costUsd - a.costUsd || b.requests - a.requests),
    topUsers: [...byUser.entries()]
      .map(([userId, d]) => ({ userId, requests: d.requests, costUsd: usd(d.costMicros), admin: d.admin }))
      .sort((a, b) => b.costUsd - a.costUsd || b.requests - a.requests)
      .slice(0, 10),
  };
}

export async function getAiUsage(days: number) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await prisma.aiThemeRequest.findMany({
    where: { createdAt: { gte: since } },
    select: {
      createdAt: true,
      userId: true,
      exempt: true,
      model: true,
      status: true,
      inputTokens: true,
      outputTokens: true,
      cacheReadTokens: true,
      cacheWriteTokens: true,
      costMicros: true,
      durationMs: true,
    },
  });
  const summary = summarizeAiUsage(rows, days);
  const users = await prisma.user.findMany({
    where: { id: { in: summary.topUsers.map((u) => u.userId) } },
    select: { id: true, arenaUsername: true },
  });
  const names = new Map(users.map((u) => [u.id, u.arenaUsername]));
  return {
    ...summary,
    topUsers: summary.topUsers.map(({ userId, ...u }) => ({
      ...u,
      username: names.get(userId) ?? "(deleted user)",
    })),
  };
}

/** Build activity: build requests per day and how they ended. */
export async function getBuildActivity(days: number) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [rows, failingSites, publishedSites] = await Promise.all([
    prisma.buildRequest.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, status: true, trigger: true },
    }),
    prisma.site.count({ where: { lastBuildError: { not: null } } }),
    prisma.site.count({ where: { published: true } }),
  ]);
  const daily = new Map(dayKeys(days).map((k) => [k, 0]));
  const byStatus: Record<string, number> = {};
  const byTrigger: Record<string, number> = {};
  for (const r of rows) {
    const k = r.createdAt.toISOString().slice(0, 10);
    if (daily.has(k)) daily.set(k, daily.get(k)! + 1);
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    byTrigger[r.trigger] = (byTrigger[r.trigger] ?? 0) + 1;
  }
  return {
    requests: rows.length,
    byStatus,
    byTrigger,
    daily: [...daily.entries()].map(([date, count]) => ({ date, count })),
    failingSites,
    publishedSites,
  };
}

/**
 * Database numbers Postgres reports about itself (Neon through Vercel has no API key, so this
 * is all we can see): size, largest tables, connections, cache hit rate and row writes.
 */
export async function getDatabaseStats() {
  const [[size], tables, [activity], [maxConn], [db]] = await Promise.all([
    prisma.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`,
    prisma.$queryRaw<{ name: string; bytes: bigint; rows: number }[]>`
      SELECT c.relname AS name,
             pg_total_relation_size(c.oid) AS bytes,
             c.reltuples::float8 AS rows
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname = 'public'
      ORDER BY pg_total_relation_size(c.oid) DESC
      LIMIT 12`,
    prisma.$queryRaw<{ total: bigint; active: bigint }[]>`
      SELECT count(*) AS total,
             count(*) FILTER (WHERE state = 'active') AS active
      FROM pg_stat_activity
      WHERE datname = current_database()`,
    prisma.$queryRaw<{ max: number }[]>`
      SELECT setting::int AS max FROM pg_settings WHERE name = 'max_connections'`,
    prisma.$queryRaw<
      {
        blks_hit: bigint;
        blks_read: bigint;
        tup_inserted: bigint;
        tup_updated: bigint;
        tup_deleted: bigint;
        xact_commit: bigint;
        since: Date | null;
      }[]
    >`
      SELECT blks_hit, blks_read, tup_inserted, tup_updated, tup_deleted, xact_commit,
             COALESCE(stats_reset, pg_postmaster_start_time()) AS since
      FROM pg_stat_database
      WHERE datname = current_database()`,
  ]);
  return {
    sizeBytes: Number(size.bytes),
    // reltuples is -1 until Postgres first analyzes a table: unknown, not zero.
    tables: tables.map((t) => ({
      name: t.name,
      bytes: Number(t.bytes),
      rows: t.rows < 0 ? null : Math.round(t.rows),
    })),
    connections: {
      total: Number(activity?.total ?? 0),
      active: Number(activity?.active ?? 0),
      max: maxConn?.max ?? null,
    },
    activity: db ? summarizeDbActivity(db) : null,
  };
}

/** Cache hit rate and row writes from a pg_stat_database row. Counters are bigint. */
export function summarizeDbActivity(row: {
  blks_hit: bigint | number;
  blks_read: bigint | number;
  tup_inserted: bigint | number;
  tup_updated: bigint | number;
  tup_deleted: bigint | number;
  xact_commit: bigint | number;
  since: Date | null;
}) {
  const hit = Number(row.blks_hit);
  const read = Number(row.blks_read);
  return {
    // Share of page reads served from memory; null when nothing has been read yet.
    cacheHitRate: hit + read > 0 ? hit / (hit + read) : null,
    inserted: Number(row.tup_inserted),
    updated: Number(row.tup_updated),
    deleted: Number(row.tup_deleted),
    commits: Number(row.xact_commit),
    // Counters restart when the compute restarts (Neon suspends idle computes), so show the window.
    since: row.since ? row.since.toISOString() : null,
  };
}
