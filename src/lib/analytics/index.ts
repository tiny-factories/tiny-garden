import { prisma } from "@/lib/db";
import {
  getAiUsage,
  getBuildActivity,
  getDatabaseStats,
} from "@/lib/admin-usage";
import {
  getBlobUsage,
  scanBlobStorageNow,
  type BlobUsageResult,
} from "@/lib/blob-usage";
import { getUmamiTraffic } from "@/lib/umami-stats";
import { COST_RATES, storageCost } from "@/lib/analytics/cost-rates";
import {
  LAUNCH_MONTH,
  countByMonth,
  cumulative,
  monthDays,
  monthKeys,
  monthOf,
} from "@/lib/analytics/months";
import { settle } from "@/lib/analytics/section";
import {
  getStripeRevenue,
  type RevenueMonth,
  type StripeRevenue,
} from "@/lib/analytics/stripe-revenue";

export type SnapshotPoint = {
  day: string;
  users: number;
  sites: number;
  publishedSites: number;
  proSubscriptions: number;
  dbBytes: number;
  blobBytes: number | null;
  blobFiles: number | null;
  leftoverBytes: number | null;
};

const PRO_WHERE = {
  plan: { in: ["pro", "studio"] },
  status: { in: ["active", "past_due"] },
};

async function getSnapshots(): Promise<SnapshotPoint[]> {
  const rows = await prisma.usageSnapshot.findMany({ orderBy: { day: "asc" } });
  return rows.map((r) => ({
    day: r.day.toISOString().slice(0, 10),
    users: r.users,
    sites: r.sites,
    publishedSites: r.publishedSites,
    proSubscriptions: r.proSubscriptions,
    dbBytes: Number(r.dbBytes),
    blobBytes: r.blobBytes == null ? null : Number(r.blobBytes),
    blobFiles: r.blobFiles,
    leftoverBytes: r.leftoverBytes == null ? null : Number(r.leftoverBytes),
  }));
}

// ---------------------------------------------------------------- Growth

export type GrowthMonth = {
  month: string;
  newUsers: number;
  newSites: number;
  users: number;
  sites: number;
};

/** Pure: new and running-total users and sites per month, from creation dates. */
export function growthByMonth(
  userDates: Date[],
  siteDates: Date[],
  keys: string[],
): GrowthMonth[] {
  const first = keys[0];
  const before = (ds: Date[]) => ds.filter((d) => monthOf(d) < first).length;
  const newUsers = countByMonth(userDates, (d) => d, keys);
  const newSites = countByMonth(siteDates, (d) => d, keys);
  const users = cumulative(newUsers, before(userDates));
  const sites = cumulative(newSites, before(siteDates));
  return keys.map((month) => ({
    month,
    newUsers: newUsers.get(month)!,
    newSites: newSites.get(month)!,
    users: users.get(month)!,
    sites: sites.get(month)!,
  }));
}

export async function getGrowth() {
  const keys = monthKeys(LAUNCH_MONTH);
  const [users, sites, published, listed, pro, stripe] = await Promise.all([
    prisma.user.findMany({ select: { createdAt: true } }),
    prisma.site.findMany({ select: { createdAt: true } }),
    prisma.site.count({ where: { published: true } }),
    prisma.site.count({
      where: {
        published: true,
        noindex: false,
        showOnExplore: true,
        blobUrl: { not: null },
      },
    }),
    prisma.subscription.count({ where: PRO_WHERE }),
    settle(getStripeRevenue(), "stripe"),
  ]);
  const proMonths: RevenueMonth[] | null =
    stripe.ok && stripe.data.configured ? stripe.data.months : null;
  return {
    months: growthByMonth(
      users.map((u) => u.createdAt),
      sites.map((s) => s.createdAt),
      keys,
    ),
    totals: {
      users: users.length,
      sites: sites.length,
      published,
      listedOnExplore: listed,
      pro,
    },
    /** Pro subscribers at the end of each month, from Stripe (null without Stripe). */
    proByMonth:
      proMonths?.map((m) => ({ month: m.month, pro: m.proSubscribers })) ??
      null,
    stripeError: stripe.ok ? null : stripe.error,
  };
}

// ---------------------------------------------------------------- Storage

/** Pure: approximate Blob storage at the end of each month, from files still stored by upload month. */
export function storedByMonth(
  byUploadMonth: { month: string; bytes: number }[],
  keys: string[],
) {
  const first = keys[0];
  const base = byUploadMonth
    .filter((u) => u.month < first)
    .reduce((n, u) => n + u.bytes, 0);
  const added = new Map(keys.map((k) => [k, 0]));
  for (const u of byUploadMonth)
    if (added.has(u.month)) added.set(u.month, added.get(u.month)! + u.bytes);
  const total = cumulative(added, base);
  return keys.map((month) => ({
    month,
    addedBytes: added.get(month)!,
    storedBytes: total.get(month)!,
  }));
}

export async function getStorage({ refresh = false } = {}) {
  const keys = monthKeys(LAUNCH_MONTH);
  const [blob, database, snapshots] = await Promise.all([
    settle(getBlobUsage({ refresh }), "blob"),
    settle(getDatabaseStats(), "database"),
    settle(getSnapshots(), "snapshots"),
  ]);
  const scan = blob.ok && blob.data.configured ? blob.data : null;
  return {
    blob,
    database,
    snapshots,
    /** Approximate stored bytes per month (lower bound: deleted files aren't listed any more). */
    storedByMonth: scan ? storedByMonth(scan.byUploadMonth, keys) : null,
  };
}

// ---------------------------------------------------------------- Costs

export type CostMonth = {
  month: string;
  aiUsd: number;
  blobUsd: number | null;
  postgresUsd: number | null;
  /** Sum of the measured costs above. */
  totalUsd: number;
  revenue: number | null;
  /** Where the storage numbers came from: daily snapshots, or the approximate upload history. */
  storageBasis: "snapshots" | "approximate" | "none";
};

/** Pure: estimated monthly costs from AI spend, stored bytes and revenue. */
export function monthlyCosts(input: {
  keys: string[];
  aiByMonth: Map<string, number>;
  snapshots: Pick<SnapshotPoint, "day" | "dbBytes" | "blobBytes">[];
  storedByMonth: Map<string, number> | null;
  currentDbBytes: number | null;
  revenueByMonth: Map<string, number> | null;
  now?: Date;
}): CostMonth[] {
  const now = input.now ?? new Date();
  const current = input.keys.at(-1);
  return input.keys.map((month) => {
    const { days, elapsed } = monthDays(month, now);
    const snaps = input.snapshots.filter((s) => s.day.startsWith(month));
    const avg = (xs: number[]) =>
      xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

    const blobSnap = avg(
      snaps.flatMap((s) => (s.blobBytes == null ? [] : [s.blobBytes])),
    );
    const blobApprox = input.storedByMonth?.get(month) ?? null;
    const blobBytes = blobSnap ?? blobApprox;
    const dbBytes =
      avg(snaps.map((s) => s.dbBytes)) ??
      (month === current ? input.currentDbBytes : null);

    const blobUsd =
      blobBytes == null
        ? null
        : storageCost(
            blobBytes,
            COST_RATES.blob.storagePerGbMonth,
            elapsed,
            days,
          );
    const postgresUsd =
      dbBytes == null
        ? null
        : storageCost(
            dbBytes,
            COST_RATES.postgres.storagePerGbMonth,
            elapsed,
            days,
          );
    const aiUsd = input.aiByMonth.get(month) ?? 0;
    return {
      month,
      aiUsd,
      blobUsd,
      postgresUsd,
      totalUsd: aiUsd + (blobUsd ?? 0) + (postgresUsd ?? 0),
      revenue: input.revenueByMonth
        ? (input.revenueByMonth.get(month) ?? 0)
        : null,
      storageBasis:
        blobSnap != null
          ? "snapshots"
          : blobApprox != null
            ? "approximate"
            : "none",
    };
  });
}

export type RevenueSummary =
  | { configured: false }
  | { configured: true; error: string }
  | {
      configured: true;
      currency: string;
      mrr: number;
      activeSubscriptions: number;
    };

function revenueSummary(
  stripe: Awaited<ReturnType<typeof settle<StripeRevenue>>>,
): RevenueSummary {
  if (!stripe.ok) return { configured: true, error: stripe.error };
  if (!stripe.data.configured) return { configured: false };
  const { currency, mrr, activeSubscriptions } = stripe.data;
  return { configured: true, currency, mrr, activeSubscriptions };
}

export async function getCosts() {
  const keys = monthKeys(LAUNCH_MONTH);
  const [ai, blob, database, snapshots, stripe] = await Promise.all([
    settle(getAiUsage(), "ai"),
    settle(getBlobUsage(), "blob"),
    settle(getDatabaseStats(), "database"),
    settle(getSnapshots(), "snapshots"),
    settle(getStripeRevenue(), "stripe"),
  ]);
  const scan = blob.ok && blob.data.configured ? blob.data : null;
  const revenue = stripe.ok && stripe.data.configured ? stripe.data : null;
  const months = monthlyCosts({
    keys,
    aiByMonth: new Map(
      ai.ok ? ai.data.monthly.map((m) => [m.month, m.costUsd]) : [],
    ),
    snapshots: snapshots.ok ? snapshots.data : [],
    storedByMonth: scan
      ? new Map(
          storedByMonth(scan.byUploadMonth, keys).map((m) => [
            m.month,
            m.storedBytes,
          ]),
        )
      : null,
    currentDbBytes: database.ok ? database.data.sizeBytes : null,
    revenueByMonth: revenue
      ? new Map(revenue.months.map((m) => [m.month, m.revenue]))
      : null,
  });
  return {
    months,
    rates: COST_RATES,
    ai,
    revenue: revenueSummary(stripe),
    blobConfigured: blob.ok ? blob.data.configured : true,
    errors: [ai, blob, database, snapshots].flatMap((s) =>
      s.ok ? [] : [s.error],
    ),
  };
}

// ---------------------------------------------------------------- Builds & traffic

export const getBuilds = getBuildActivity;
export const getTraffic = getUmamiTraffic;

// ---------------------------------------------------------------- Overview

/** Everything the Overview tab needs, each part failing on its own. */
export async function getOverview() {
  const [growth, traffic, costs, storage, builds] = await Promise.all([
    settle(getGrowth(), "growth"),
    settle(getTraffic(), "traffic"),
    settle(getCosts(), "costs"),
    settle(getStorage(), "storage"),
    settle(getBuilds(), "builds"),
  ]);
  // The overview only needs storage totals and the monthly series, not the per-site table.
  const slimStorage = storage.ok
    ? {
        ok: true as const,
        data: {
          storedByMonth: storage.data.storedByMonth,
          blob: slimBlob(storage.data.blob),
          databaseBytes: storage.data.database.ok
            ? storage.data.database.data.sizeBytes
            : null,
        },
      }
    : storage;
  return { growth, traffic, costs, storage: slimStorage, builds };
}

function slimBlob(blob: Awaited<ReturnType<typeof settle<BlobUsageResult>>>) {
  if (!blob.ok) return blob;
  if (!blob.data.configured)
    return { ok: true as const, data: { configured: false as const } };
  const { totalBytes, totalFiles, leftovers, scannedAt } = blob.data;
  const leftoverBytes =
    leftovers.deletedSites.bytes +
    leftovers.unused.bytes +
    leftovers.other.bytes;
  return {
    ok: true as const,
    data: {
      configured: true as const,
      totalBytes,
      totalFiles,
      leftoverBytes,
      scannedAt,
    },
  };
}

// ---------------------------------------------------------------- Daily snapshot

/** Record today's totals (UTC day). Re-running on the same day overwrites that day's row. */
export async function takeUsageSnapshot(now = new Date()) {
  const day = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const [users, sites, publishedSites, proSubscriptions, [size]] =
    await Promise.all([
      prisma.user.count(),
      prisma.site.count(),
      prisma.site.count({ where: { published: true } }),
      prisma.subscription.count({ where: PRO_WHERE }),
      prisma.$queryRaw<
        { bytes: bigint }[]
      >`SELECT pg_database_size(current_database()) AS bytes`,
    ]);
  let blob: { bytes: number; files: number; leftovers: number } | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const scan = await scanBlobStorageNow();
      const l = scan.leftovers;
      blob = {
        bytes: scan.totalBytes,
        files: scan.totalFiles,
        leftovers: l.deletedSites.bytes + l.unused.bytes + l.other.bytes,
      };
    } catch (e) {
      console.error("[snapshot] blob scan failed", e);
    }
  }
  const data = {
    users,
    sites,
    publishedSites,
    proSubscriptions,
    dbBytes: size.bytes,
    blobBytes: blob ? BigInt(blob.bytes) : null,
    blobFiles: blob?.files ?? null,
    leftoverBytes: blob ? BigInt(blob.leftovers) : null,
  };
  await prisma.usageSnapshot.upsert({
    where: { day },
    create: { day, ...data },
    update: data,
  });
  return {
    day: day.toISOString().slice(0, 10),
    users,
    sites,
    blob: Boolean(blob),
  };
}
