"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { AdminHeader, AdminHeaderSkeleton } from "@/components/admin-header";
import {
  ChartCard,
  TrendTile,
  monthLabel,
  type ChartSeries,
} from "@/components/analytics/charts";
import {
  bytes,
  change,
  compact,
  count,
  duration,
  pct,
  shortDate,
  timeAgo,
  usd,
  usdAxis,
} from "@/components/analytics/format";
import {
  ErrorNote,
  LINK,
  Note,
  NotSetUp,
  SectionTitle,
  TILE_GRID,
  Table,
} from "@/components/analytics/ui";
import { ADMIN_MAIN_CLASS } from "@/lib/admin-layout";
import type {
  getBuilds,
  getCosts,
  getGrowth,
  getOverview,
  getStorage,
  getTraffic,
} from "@/lib/analytics";
import type { Section } from "@/lib/analytics/section";
import {
  ANALYTICS_TABS,
  tabHref,
  type AnalyticsTab,
} from "@/components/analytics/tabs";

type Data<F extends (...a: never[]) => unknown> = Awaited<ReturnType<F>>;
type Growth = Data<typeof getGrowth>;
type Traffic = Data<typeof getTraffic>;
type Costs = Data<typeof getCosts>;
type Storage = Data<typeof getStorage>;
type Builds = Data<typeof getBuilds>;
type Overview = Data<typeof getOverview>;

const VERCEL_USAGE = "https://vercel.com/tiny-factories/~/usage";

const last = <T,>(xs: T[]) => xs[xs.length - 1];
const prev = <T,>(xs: T[]) => xs[xs.length - 2];

// ---------------------------------------------------------------- shell

export function AnalyticsDashboard({ tab }: { tab: AnalyticsTab }) {
  const router = useRouter();
  const [state, setState] = useState<
    | { tab: AnalyticsTab; data: unknown }
    | { tab: AnalyticsTab; error: string }
    | null
  >(null);

  const load = useCallback(
    (method: "GET" | "POST" = "GET") =>
      fetch(`/api/admin/analytics/${tab}`, {
        method,
        credentials: "same-origin",
      }).then(async (r) => {
        if (r.status === 401) return router.push("/login");
        if (r.status === 403) return router.push("/sites");
        const json = await r.json().catch(() => ({}));
        if (!r.ok)
          throw new Error(json.error || `Request failed (${r.status})`);
        setState({ tab, data: json });
      }),
    [tab, router],
  );

  useEffect(() => {
    let cancelled = false;
    load().catch((e) => {
      if (!cancelled)
        setState({
          tab,
          error: e instanceof Error ? e.message : "Failed to load",
        });
    });
    return () => {
      cancelled = true;
    };
  }, [tab, load]);

  const ready = state && state.tab === tab ? state : null;

  return (
    <main className={ADMIN_MAIN_CLASS} aria-busy={!ready}>
      {ready ? <AdminHeader current="analytics" /> : <AdminHeaderSkeleton />}
      <nav aria-label="Analytics" className="-mx-4 mb-8 overflow-x-auto px-4">
        <ul className="flex min-w-max gap-5 border-b border-neutral-100 text-sm dark:border-neutral-800">
          {ANALYTICS_TABS.map((t) => (
            <li key={t.id}>
              <Link
                href={tabHref(t.id)}
                aria-current={t.id === tab ? "page" : undefined}
                className={`-mb-px block border-b-2 pb-2 transition-colors ${
                  t.id === tab
                    ? "border-neutral-900 text-neutral-900 dark:border-neutral-100 dark:text-neutral-100"
                    : "border-transparent text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                }`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!ready ? (
        <TabSkeleton />
      ) : "error" in ready ? (
        <ErrorNote error={ready.error} />
      ) : (
        <TabBody tab={tab} data={ready.data} rescan={() => load("POST")} />
      )}
    </main>
  );
}

function TabBody({
  tab,
  data,
  rescan,
}: {
  tab: AnalyticsTab;
  data: unknown;
  rescan: () => Promise<unknown>;
}) {
  switch (tab) {
    case "overview":
      return <OverviewTab data={data as Overview} />;
    case "growth":
      return <GrowthTab data={data as Growth} />;
    case "traffic":
      return <TrafficTab data={data as Traffic} />;
    case "costs":
      return <CostsTab data={data as Costs} />;
    case "storage":
      return <StorageTab data={data as Storage} rescan={rescan} />;
    case "builds":
      return <BuildsTab data={data as Builds} />;
  }
}

function TabSkeleton() {
  return (
    <div className="animate-pulse" aria-hidden>
      <div className={TILE_GRID}>
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[7.5rem] rounded border border-neutral-100 p-4 dark:border-neutral-800"
          >
            <div className="h-3 w-16 rounded bg-neutral-200 dark:bg-neutral-800" />
            <div className="mt-2 h-7 w-20 rounded bg-neutral-200 dark:bg-neutral-800" />
          </div>
        ))}
      </div>
      <div className="mt-8 h-72 rounded border border-neutral-100 dark:border-neutral-800" />
    </div>
  );
}

function SectionOr<T>({
  section,
  title,
  children,
}: {
  section: Section<T>;
  title?: string;
  children: (d: T) => ReactNode;
}) {
  if (!section.ok) {
    return (
      <div>
        {title && <SectionTitle title={title} />}
        <ErrorNote error={section.error} />
      </div>
    );
  }
  return <>{children(section.data)}</>;
}

// ---------------------------------------------------------------- Overview

function OverviewTab({ data }: { data: Overview }) {
  const g = data.growth.ok ? data.growth.data : null;
  const t =
    data.traffic.ok &&
    data.traffic.data.configured &&
    !("error" in data.traffic.data)
      ? data.traffic.data
      : null;
  const trafficNote =
    !data.traffic.ok ||
    (data.traffic.data.configured && "error" in data.traffic.data)
      ? "Umami error, see Traffic"
      : "Umami not connected";
  const c = data.costs.ok ? data.costs.data : null;
  const s = data.storage.ok ? data.storage.data : null;
  const b = data.builds.ok ? data.builds.data : null;
  const blob = s && s.blob.ok && s.blob.data.configured ? s.blob.data : null;
  const cm = c ? last(c.months) : null;
  const revenueOn = c?.revenue.configured && !("error" in c.revenue);

  return (
    <div>
      <p className="mb-4 text-sm text-neutral-500 dark:text-neutral-400">
        This month so far, with the trend since launch. Each card opens its tab.
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <TrendTile
          label="Users"
          value={g ? count(g.totals.users) : "—"}
          sub={
            g
              ? `+${count(last(g.months).newUsers)} this month`
              : "Couldn't load"
          }
          trend={g?.months.map((m) => m.users)}
          href={tabHref("growth")}
        />
        <TrendTile
          label="Sites"
          value={g ? count(g.totals.sites) : "—"}
          sub={
            g
              ? `${count(g.totals.published)} published, ${count(g.totals.listedOnExplore)} on Explore`
              : undefined
          }
          trend={g?.months.map((m) => m.sites)}
          href={tabHref("growth")}
        />
        <TrendTile
          label="Visitors this month"
          value={t ? compact(t.thisMonth.visitors) : "—"}
          sub={t ? `${compact(t.lastMonth.visitors)} last month` : trafficNote}
          trend={t?.months.map((m) => m.visitors)}
          href={tabHref("traffic")}
        />
        <TrendTile
          label="Revenue this month"
          value={revenueOn && cm?.revenue != null ? usd(cm.revenue) : "—"}
          sub={
            revenueOn && c?.revenue.configured && "mrr" in c.revenue
              ? `${usd(c.revenue.mrr)} MRR, ${count(c.revenue.activeSubscriptions)} paying`
              : "Stripe not connected here"
          }
          trend={revenueOn ? c?.months.map((m) => m.revenue ?? 0) : undefined}
          href={tabHref("costs")}
        />
        <TrendTile
          label="Measured costs this month"
          value={cm ? usd(cm.totalUsd) : "—"}
          sub="AI and storage only"
          trend={c?.months.map((m) => m.totalUsd)}
          href={tabHref("costs")}
        />
        <TrendTile
          label="File storage"
          value={blob ? bytes(blob.totalBytes) : "—"}
          sub={
            blob
              ? `${bytes(blob.leftoverBytes)} leftover`
              : "Blob not connected here"
          }
          trend={s?.storedByMonth?.map((m) => m.storedBytes)}
          href={tabHref("storage")}
        />
        <TrendTile
          label="Database"
          value={s?.databaseBytes != null ? bytes(s.databaseBytes) : "—"}
          sub="Postgres on Neon"
          href={tabHref("storage")}
        />
        <TrendTile
          label="Builds this month"
          value={
            b ? count(last(b.monthly).accepted + last(b.monthly).other) : "—"
          }
          sub={
            b ? `${count(b.failingSites)} sites failing to build` : undefined
          }
          trend={b?.monthly.map((m) => m.accepted + m.other)}
          href={tabHref("builds")}
        />
      </div>
      {[data.growth, data.traffic, data.costs, data.storage, data.builds].some(
        (x) => !x.ok,
      ) && (
        <div className="mt-4">
          <Note>
            Some cards couldn&apos;t load; open their tab for the error.
          </Note>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Growth

function GrowthTab({ data }: { data: Growth }) {
  const months = data.months.map((m) => m.month);
  const thisM = last(data.months);
  const lastM = prev(data.months);
  return (
    <div className="space-y-6">
      <div className={TILE_GRID}>
        <TrendTile
          label="Users"
          value={count(data.totals.users)}
          sub={`+${thisM.newUsers} this month`}
        />
        <TrendTile
          label="Sites"
          value={count(data.totals.sites)}
          sub={`+${thisM.newSites} this month`}
        />
        <TrendTile
          label="Published"
          value={count(data.totals.published)}
          sub={`${count(data.totals.listedOnExplore)} listed on Explore`}
        />
        <TrendTile
          label="Pro accounts"
          value={count(data.totals.pro)}
          sub="on the Pro plan now"
        />
      </div>
      <ChartCard
        title="New users and sites"
        note={
          lastM
            ? `Last month: ${lastM.newUsers} users, ${lastM.newSites} sites`
            : undefined
        }
        months={months}
        series={[
          {
            key: "u",
            label: "New users",
            values: data.months.map((m) => m.newUsers),
            color: 1,
          },
          {
            key: "s",
            label: "New sites",
            values: data.months.map((m) => m.newSites),
            color: 2,
          },
        ]}
        format={count}
        axisFormat={compact}
      />
      <ChartCard
        title="Total users and sites"
        months={months}
        mode="lines"
        series={[
          {
            key: "u",
            label: "Users",
            values: data.months.map((m) => m.users),
            color: 1,
          },
          {
            key: "s",
            label: "Sites",
            values: data.months.map((m) => m.sites),
            color: 2,
          },
        ]}
        format={count}
        axisFormat={compact}
        footnote="Counts accounts and sites that still exist. Deleted ones aren't in the database, so earlier months may read a little low."
      />
      {data.proByMonth && data.proByMonth.every((m) => m.pro === 0) ? (
        <NotSetUp title="Paying subscribers">
          No tiny.garden subscriptions in Stripe yet. Pro accounts above were
          granted in the app.
        </NotSetUp>
      ) : data.proByMonth ? (
        <ChartCard
          title="Paying subscribers"
          note="Stripe subscriptions at the end of each month"
          months={months}
          series={[
            {
              key: "p",
              label: "Paying subscribers",
              values: data.proByMonth.map((m) => m.pro),
              color: 1,
            },
          ]}
          format={count}
        />
      ) : (
        <NotSetUp title="Paying subscribers over time">
          {data.stripeError
            ? `Stripe returned an error: ${data.stripeError}`
            : "Needs Stripe, which is only connected on tiny.garden."}
        </NotSetUp>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Traffic

function TrafficTab({ data }: { data: Traffic }) {
  if (!data.configured) {
    return (
      <NotSetUp title="Umami isn't connected">
        {data.reason} Traffic comes from Umami at{" "}
        <a
          className={LINK}
          href="https://umami.tinyfactories.space"
          target="_blank"
          rel="noreferrer"
        >
          umami.tinyfactories.space
        </a>
        .
      </NotSetUp>
    );
  }
  if ("error" in data) {
    return (
      <div className="space-y-3">
        <ErrorNote error={data.error} />
        <Note>
          <a
            className={LINK}
            href={data.dashboardUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open Umami
          </a>
        </Note>
      </div>
    );
  }
  const months = data.months.map((m) => m.month);
  const tm = data.thisMonth;
  const lm = data.lastMonth;
  const vs = (a: number, b: number) =>
    change(a, b)
      ? `${change(a, b)} vs last month (${compact(b)})`
      : `last month ${compact(b)}`;
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Note>
          tiny.garden itself, not the hosted sites.{" "}
          <a
            className={LINK}
            href={data.dashboardUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open Umami
          </a>
        </Note>
      </div>
      <div className={TILE_GRID}>
        <TrendTile
          label="Visitors this month"
          value={compact(tm.visitors)}
          sub={vs(tm.visitors, lm.visitors)}
        />
        <TrendTile
          label="Pageviews this month"
          value={compact(tm.pageviews)}
          sub={vs(tm.pageviews, lm.pageviews)}
        />
        <TrendTile
          label="Bounce rate"
          value={pct(tm.bounceRate)}
          sub={`last month ${pct(lm.bounceRate)}`}
        />
        <TrendTile
          label="Visit length"
          value={duration(tm.avgVisitSeconds)}
          sub={`last month ${duration(lm.avgVisitSeconds)}`}
        />
      </div>
      <ChartCard
        title="Visitors"
        months={months}
        series={[
          {
            key: "v",
            label: "Visitors",
            values: data.months.map((m) => m.visitors),
            color: 1,
          },
        ]}
        format={count}
        axisFormat={compact}
      />
      <ChartCard
        title="Pageviews"
        months={months}
        series={[
          {
            key: "p",
            label: "Pageviews",
            values: data.months.map((m) => m.pageviews),
            color: 1,
          },
        ]}
        format={count}
        axisFormat={compact}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Table
          head={["Top pages, last 30 days", "Views"]}
          rows={data.topPages.map((p) => [
            <code key="p" className="break-all text-xs">
              {p.x}
            </code>,
            count(p.y),
          ])}
          empty="No pageviews yet."
        />
        <Table
          head={["Top referrers, last 30 days", "Visits"]}
          rows={data.topReferrers.map((p) => [p.x, count(p.y)])}
          empty="No referrers yet."
        />
      </div>
      {data.events.length > 0 && (
        <Table
          head={["Events, last 30 days", "Count"]}
          rows={data.events.map((e) => [e.x, count(e.y)])}
          empty=""
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Costs

function CostsTab({ data }: { data: Costs }) {
  const months = data.months.map((m) => m.month);
  const cm = last(data.months);
  const lm = prev(data.months);
  const rev = data.revenue;
  const revenueOn = rev.configured && !("error" in rev);
  const storage = (m: Costs["months"][number]) =>
    (m.blobUsd ?? 0) + (m.postgresUsd ?? 0);
  const approxMonths = data.months.filter(
    (m) => m.storageBasis === "approximate",
  ).length;

  const costSeries: ChartSeries[] = [
    {
      key: "ai",
      label: "AI themes",
      values: data.months.map((m) => m.aiUsd),
      color: 1,
    },
    {
      key: "blob",
      label: "File storage",
      values: data.months.map((m) => m.blobUsd),
      color: 2,
    },
    {
      key: "pg",
      label: "Database storage",
      values: data.months.map((m) => m.postgresUsd),
      color: 3,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded border border-neutral-100 px-4 py-3 text-xs leading-relaxed text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
        <p>
          <span className="font-medium text-neutral-700 dark:text-neutral-300">
            Measured here:
          </span>{" "}
          AI theme generation (token counts at Anthropic list prices) and
          storage (stored bytes at list prices: Blob $
          {data.rates.blob.storagePerGbMonth}/GB-month, Neon $
          {data.rates.postgres.storagePerGbMonth}/GB-month, as of{" "}
          {shortDate(data.rates.asOf)}).
        </p>
        <p className="mt-1">
          <span className="font-medium text-neutral-700 dark:text-neutral-300">
            Not measured:
          </span>{" "}
          Vercel functions and bandwidth, Blob data transfer, Neon compute, and
          the Vercel plan itself. Those are usually most of the bill: see{" "}
          <a
            className={LINK}
            href={VERCEL_USAGE}
            target="_blank"
            rel="noreferrer"
          >
            Vercel usage
          </a>
          .
        </p>
      </div>

      <div className={TILE_GRID}>
        <TrendTile
          label="Revenue this month"
          value={revenueOn && cm.revenue != null ? usd(cm.revenue) : "—"}
          sub={
            revenueOn && "mrr" in rev
              ? `${usd(rev.mrr)} MRR`
              : rev.configured && "error" in rev
                ? "Stripe error"
                : "Stripe only on tiny.garden"
          }
        />
        <TrendTile
          label="Measured costs this month"
          value={usd(cm.totalUsd)}
          sub={lm ? `last month ${usd(lm.totalUsd)}` : undefined}
        />
        <TrendTile
          label="AI this month"
          value={usd(cm.aiUsd)}
          sub={lm ? `last month ${usd(lm.aiUsd)}` : undefined}
        />
        <TrendTile
          label="Storage this month"
          value={usd(storage(cm))}
          sub={
            data.blobConfigured
              ? `last month ${lm ? usd(storage(lm)) : "—"}`
              : "Blob only on tiny.garden"
          }
        />
      </div>

      {revenueOn && (
        <ChartCard
          title="Revenue and measured costs"
          months={months}
          series={[
            {
              key: "r",
              label: "Revenue",
              values: data.months.map((m) => m.revenue),
              color: 1,
            },
            {
              key: "c",
              label: "Measured costs",
              values: data.months.map((m) => m.totalUsd),
              color: 2,
            },
          ]}
          format={(n) => usd(n)}
          axisFormat={usdAxis}
          footnote="Revenue is Stripe charges net of refunds. Costs leave out hosting and compute (see above)."
        />
      )}
      {rev.configured && "error" in rev && (
        <ErrorNote error={`Stripe: ${rev.error}`} />
      )}

      <ChartCard
        title="Measured costs by type"
        months={months}
        mode="stacked"
        series={costSeries}
        format={(n) => usd(n)}
        axisFormat={usdAxis}
        footnote={
          approxMonths > 0
            ? "Storage before daily snapshots began is estimated from the files still stored, so it reads low for months with since-deleted sites. The current month is so far."
            : "The current month is so far."
        }
      />

      <SectionOr section={data.ai} title="AI themes">
        {(ai) =>
          ai.requests === 0 ? (
            <NotSetUp title="AI themes">
              No AI theme requests recorded yet. Recording started on Dec 21,
              2026; each request&apos;s tokens and cost show here.
            </NotSetUp>
          ) : (
            <div>
              <SectionTitle
                title="AI themes, all time"
                note={`${count(ai.requests)} requests, ${usd(ai.costUsd)}`}
              />
              <div className={`${TILE_GRID} mb-4`}>
                <TrendTile
                  label="Average request"
                  value={ai.avgCostUsd == null ? "—" : usd(ai.avgCostUsd)}
                  sub={
                    ai.avgDurationMs == null
                      ? undefined
                      : `${(ai.avgDurationMs / 1000).toFixed(1)}s`
                  }
                />
                <TrendTile
                  label="Succeeded"
                  value={count(ai.succeeded)}
                  sub={`${count(ai.failed)} failed`}
                />
                <TrendTile
                  label="Tokens"
                  value={compact(
                    ai.inputTokens + ai.cacheReadTokens + ai.cacheWriteTokens,
                  )}
                  sub={`${compact(ai.outputTokens)} out`}
                />
                <TrendTile
                  label="Prompt cache hits"
                  value={pct(ai.cacheHitRate)}
                  sub="of prompt tokens"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Table
                  head={["Model", "Requests", "Spend"]}
                  rows={ai.byModel.map((m) => [
                    <code key="m" className="text-xs">
                      {m.model}
                    </code>,
                    count(m.requests),
                    usd(m.costUsd),
                  ])}
                  empty="No requests yet."
                />
                <Table
                  head={["Top users", "Requests", "Spend"]}
                  rows={ai.topUsers.map((u) => [
                    <span key="u">
                      {u.username}
                      {u.admin && (
                        <span className="ml-1.5 text-xs text-neutral-400">
                          admin
                        </span>
                      )}
                    </span>,
                    count(u.requests),
                    usd(u.costUsd),
                  ])}
                  empty="No requests yet."
                />
              </div>
              {ai.untracked > 0 && (
                <div className="mt-2">
                  <Note>
                    {count(ai.untracked)} requests have no token counts (still
                    running, or lost).
                  </Note>
                </div>
              )}
            </div>
          )
        }
      </SectionOr>
    </div>
  );
}

// ---------------------------------------------------------------- Storage

function StorageTab({
  data,
  rescan,
}: {
  data: Storage;
  rescan: () => Promise<unknown>;
}) {
  const [scanning, setScanning] = useState(false);
  const blob =
    data.blob.ok && data.blob.data.configured ? data.blob.data : null;
  const snaps = data.snapshots.ok ? data.snapshots.data : [];
  const db = data.database.ok ? data.database.data : null;

  // Month-end values: the last snapshot in a month where we have one, else the upload-date estimate.
  const months = data.storedByMonth?.map((m) => m.month) ?? [];
  const snapFor = (month: string) =>
    snaps.filter((s) => s.day.startsWith(month)).at(-1) ?? null;
  const stored =
    data.storedByMonth?.map(
      (m) => snapFor(m.month)?.blobBytes ?? m.storedBytes,
    ) ?? [];
  const leftover = blob
    ? blob.leftovers.deletedSites.bytes +
      blob.leftovers.unused.bytes +
      blob.leftovers.other.bytes
    : 0;
  const leftoverFiles = blob
    ? blob.leftovers.deletedSites.files +
      blob.leftovers.unused.files +
      blob.leftovers.other.files
    : 0;

  return (
    <div className="space-y-6">
      <div className={TILE_GRID}>
        <TrendTile
          label="File storage (Blob)"
          value={blob ? bytes(blob.totalBytes) : "—"}
          sub={blob ? `${count(blob.totalFiles)} files` : "Only on tiny.garden"}
        />
        <TrendTile
          label="Leftover files"
          value={blob ? bytes(leftover) : "—"}
          sub={
            blob
              ? `${blob.totalBytes ? Math.round((leftover / blob.totalBytes) * 100) : 0}% · ${count(leftoverFiles)} files`
              : undefined
          }
        />
        <TrendTile
          label="Database"
          value={db ? bytes(db.sizeBytes) : "—"}
          sub={db ? `${db.tables.length} tables` : undefined}
        />
        <TrendTile
          label="Average site"
          value={
            blob && blob.siteCount
              ? bytes(
                  (blob.totalBytes -
                    blob.leftovers.deletedSites.bytes -
                    blob.leftovers.other.bytes) /
                    blob.siteCount,
                )
              : "—"
          }
          sub={blob ? `${count(blob.siteCount)} sites with files` : undefined}
        />
      </div>

      {data.blob.ok && !data.blob.data.configured && (
        <NotSetUp title="Blob storage isn't connected here">
          There&apos;s no <code>BLOB_READ_WRITE_TOKEN</code> on this server (on
          purpose for local development). It shows on tiny.garden.
        </NotSetUp>
      )}
      {!data.blob.ok && <ErrorNote error={`Blob scan: ${data.blob.error}`} />}

      {blob && data.storedByMonth && (
        <>
          <ChartCard
            title="File storage over time"
            note={
              <>
                Scanned {timeAgo(blob.scannedAt)}.{" "}
                <button
                  type="button"
                  className={`${LINK} disabled:no-underline disabled:opacity-60`}
                  disabled={scanning}
                  onClick={() => {
                    setScanning(true);
                    rescan().finally(() => setScanning(false));
                  }}
                >
                  {scanning ? "Scanning…" : "Scan again"}
                </button>
              </>
            }
            months={months}
            mode="lines"
            series={[{ key: "b", label: "Stored", values: stored, color: 1 }]}
            format={bytes}
            axisFormat={bytes}
            footnote={
              snaps.length
                ? `Daily snapshots since ${shortDate(snaps[0].day)}; earlier months are estimated from files still stored, so they read low.`
                : "Estimated from files still stored, by upload month. Files from deleted sites that were already cleaned up aren't counted, so earlier months read low. Daily snapshots replace this from the first day they run."
            }
          />
          <ChartCard
            title="Added per month"
            months={months}
            series={[
              {
                key: "a",
                label: "Added",
                values: data.storedByMonth.map((m) => m.addedBytes),
                color: 1,
              },
            ]}
            format={bytes}
            axisFormat={bytes}
            footnote="Files still stored, by the month they were uploaded."
          />

          <div>
            <SectionTitle title="Leftover files" />
            <ul className="space-y-1 text-sm text-neutral-600 dark:text-neutral-300">
              <li>
                <span className="font-medium tabular-nums">
                  {bytes(blob.leftovers.deletedSites.bytes)}
                </span>{" "}
                in {count(blob.leftovers.deletedSites.folders)} folders for
                sites that no longer exist (deleted, or the subdomain or Are.na
                username changed).
              </li>
              <li>
                <span className="font-medium tabular-nums">
                  {bytes(blob.leftovers.unused.bytes)}
                </span>{" "}
                in {count(blob.leftovers.unused.files)} pages and images that{" "}
                {count(blob.leftovers.unused.sites)} sites no longer use after a
                rebuild.
              </li>
              {blob.leftovers.other.files > 0 && (
                <li>
                  <span className="font-medium tabular-nums">
                    {bytes(blob.leftovers.other.bytes)}
                  </span>{" "}
                  in {count(blob.leftovers.other.files)} files in old-style
                  folders no site uses any more.
                </li>
              )}
            </ul>
            {blob.unchecked.sites > 0 && (
              <div className="mt-2">
                <Note>
                  Unused images can only be spotted on sites built since this
                  check was added: {count(blob.unchecked.sites)} sites (
                  {bytes(blob.unchecked.bytes)}) haven&apos;t been rebuilt yet.
                  Their old pages are already counted.
                </Note>
              </div>
            )}
          </div>

          <div>
            <SectionTitle title="Largest sites" />
            <Table
              head={["Site", "Files", "Unused", "Size"]}
              rows={blob.sites.map((s) => [
                <a
                  key="s"
                  href={`https://${s.subdomain}.tiny.garden`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  {s.subdomain}
                </a>,
                count(s.files),
                s.unusedFiles ? bytes(s.unusedBytes) : s.checked ? "0" : "—",
                bytes(s.bytes),
              ])}
              empty="No files."
            />
          </div>
        </>
      )}

      <SectionOr section={data.database} title="Database">
        {(d) => (
          <div>
            <SectionTitle
              title="Database"
              note={
                <>
                  Postgres on Neon, billed through Vercel.{" "}
                  <a
                    className={LINK}
                    href={VERCEL_USAGE}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Vercel usage
                  </a>
                </>
              }
            />
            <div className={`${TILE_GRID} mb-4`}>
              <TrendTile
                label="Size"
                value={bytes(d.sizeBytes)}
                sub={`${d.tables.length} tables`}
              />
              <TrendTile
                label="Connections"
                value={count(d.connections.total)}
                sub={`${count(d.connections.active)} active${d.connections.max != null ? `, max ${count(d.connections.max)}` : ""}`}
              />
              <TrendTile
                label="Cache hits"
                value={pct(d.activity?.cacheHitRate ?? null, 1)}
                sub="served from memory"
              />
              <TrendTile
                label="Rows written"
                value={
                  d.activity
                    ? compact(
                        d.activity.inserted +
                          d.activity.updated +
                          d.activity.deleted,
                      )
                    : "—"
                }
                sub={
                  d.activity?.since
                    ? `since ${shortDate(d.activity.since)}`
                    : undefined
                }
              />
            </div>
            {d.activity && (
              <div className="mb-4">
                <Note>
                  {count(d.activity.inserted)} inserted,{" "}
                  {count(d.activity.updated)} updated,{" "}
                  {count(d.activity.deleted)} deleted across{" "}
                  {count(d.activity.commits)} transactions. Postgres resets
                  these counters when the database restarts, which Neon does
                  after idling.
                </Note>
              </div>
            )}
            <Table
              head={["Largest tables", "Rows (est.)", "Size"]}
              rows={d.tables.map((t) => [
                <code key="t" className="text-xs">
                  {t.name}
                </code>,
                t.rows == null ? "—" : count(t.rows),
                bytes(t.bytes),
              ])}
              empty="No tables."
            />
          </div>
        )}
      </SectionOr>
    </div>
  );
}

// ---------------------------------------------------------------- Builds

function BuildsTab({ data }: { data: Builds }) {
  const months = data.monthly.map((m) => m.month);
  const cm = last(data.monthly);
  const lm = prev(data.monthly);
  const fmt = (o: Record<string, number>) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${count(v)} ${k.replace(/_/g, " ")}`)
      .join(", ") || "none";
  return (
    <div className="space-y-6">
      <div className={TILE_GRID}>
        <TrendTile
          label="Builds this month"
          value={count(cm.accepted + cm.other)}
          sub={lm ? `last month ${count(lm.accepted + lm.other)}` : undefined}
        />
        <TrendTile
          label="All time"
          value={count(data.requests)}
          sub={`since ${monthLabel(months[0], true)}`}
        />
        <TrendTile label="Published sites" value={count(data.publishedSites)} />
        <TrendTile
          label="Failing to build"
          value={count(data.failingSites)}
          sub="sites with a build error now"
        />
      </div>
      <ChartCard
        title="Build requests"
        months={months}
        mode="stacked"
        series={[
          {
            key: "a",
            label: "Started",
            values: data.monthly.map((m) => m.accepted),
            color: 1,
          },
          {
            key: "o",
            label: "Refused or failed",
            values: data.monthly.map((m) => m.other),
            color: 2,
          },
        ]}
        format={count}
        footnote="Builds started from the dashboard, CLI and API. Scheduled refreshes aren't logged here."
      />
      <Note>
        By outcome: {fmt(data.byStatus)}. By source: {fmt(data.byTrigger)}.
      </Note>
    </div>
  );
}
