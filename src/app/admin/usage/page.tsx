"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { AdminHeader, AdminHeaderSkeleton } from "@/components/admin-header";
import { BarChart, StatCard } from "@/components/admin-charts";
import { SegmentedControl } from "@/components/toolbar";
import { ADMIN_MAIN_CLASS } from "@/lib/admin-layout";
import type { BlobUsageResult } from "@/lib/blob-usage";
import type { UmamiOverview } from "@/lib/umami-stats";

type Section<T> = { ok: true; data: T } | { ok: false; error: string };

type AiUsage = {
  requests: number;
  succeeded: number;
  failed: number;
  untracked: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheHitRate: number | null;
  avgDurationMs: number | null;
  avgCostUsd: number | null;
  daily: { date: string; requests: number; costUsd: number }[];
  byModel: { model: string; requests: number; costUsd: number }[];
  topUsers: { username: string; requests: number; costUsd: number; admin: boolean }[];
};

type Builds = {
  requests: number;
  byStatus: Record<string, number>;
  byTrigger: Record<string, number>;
  daily: { date: string; count: number }[];
  failingSites: number;
  publishedSites: number;
};

type Database = {
  sizeBytes: number;
  tables: { name: string; bytes: number; rows: number | null }[];
  connections: { total: number; active: number; max: number | null };
  activity: {
    cacheHitRate: number | null;
    inserted: number;
    updated: number;
    deleted: number;
    commits: number;
    since: string | null;
  } | null;
};

type UsageResponse = {
  days: number;
  traffic: Section<UmamiOverview>;
  ai: Section<AiUsage>;
  builds: Section<Builds>;
  database: Section<Database>;
};

type Range = "7" | "30" | "90";

const usd = (n: number) =>
  n === 0 ? "$0" : n < 0.01 ? "<$0.01" : `$${n.toFixed(n < 10 ? 2 : 0)}`;
const usdPrecise = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(3)}`);
const count = (n: number) => n.toLocaleString("en-US");
const compact = (n: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
function bytes(n: number | null): string {
  if (n == null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}
const timeAgo = (iso: string) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return `${h} hour${h === 1 ? "" : "s"} ago`;
};
const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "?";

function SectionHeading({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="text-sm font-medium">{title}</h2>
      {note && <p className="text-xs text-neutral-400 dark:text-neutral-500">{note}</p>}
    </div>
  );
}

function SectionError({ error }: { error: string }) {
  return (
    <p className="rounded border border-red-100 px-4 py-3 text-sm text-red-600 dark:border-red-900/50 dark:text-red-400">
      Couldn&apos;t load this section: {error}
    </p>
  );
}

function Table({
  head,
  rows,
  empty,
}: {
  head: string[];
  rows: ReactNode[][];
  empty: string;
}) {
  return (
    <div className="overflow-x-auto rounded border border-neutral-100 dark:border-neutral-800">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-100 bg-neutral-50 text-left text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={head.length} className="px-3 py-3 text-neutral-400 dark:text-neutral-500">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i} className="border-b border-neutral-50 last:border-0 dark:border-neutral-800/50">
                {r.map((c, j) => (
                  <td key={j} className={`px-3 py-2 ${j > 0 ? "whitespace-nowrap text-right tabular-nums" : ""}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function TrafficSection({ traffic, days }: { traffic: Section<UmamiOverview>; days: number }) {
  if (!traffic.ok) {
    return (
      <section className="mb-10">
        <SectionHeading title="Traffic (Umami)" />
        <SectionError error={traffic.error} />
      </section>
    );
  }
  const t = traffic.data;
  const link =
    "dashboardUrl" in t ? (
      <a
        href={t.dashboardUrl}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2 hover:text-neutral-600 dark:hover:text-neutral-300"
      >
        Open Umami
      </a>
    ) : undefined;
  if (!t.configured) {
    return (
      <section className="mb-10">
        <SectionHeading title="Traffic (Umami)" />
        <p className="text-xs text-neutral-400 dark:text-neutral-500">{t.reason}</p>
      </section>
    );
  }
  if ("error" in t) {
    return (
      <section className="mb-10">
        <SectionHeading title="Traffic (Umami)" note={link} />
        <SectionError error={t.error} />
      </section>
    );
  }
  const minutes = t.avgVisitSeconds == null ? null : t.avgVisitSeconds / 60;
  return (
    <section className="mb-10">
      <SectionHeading title="Traffic (Umami)" note={<>tiny.garden itself, not the sites it hosts. {link}</>} />
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label={`Visitors, ${days}d`}
          value={compact(t.visitors)}
          sub={`${compact(t.visits)} visits`}
          chart={<BarChart data={t.daily.map((d) => d.visitors)} color="#1a1a1a" />}
        />
        <StatCard
          label="Pageviews"
          value={compact(t.pageviews)}
          sub={t.visits ? `${(t.pageviews / t.visits).toFixed(1)} per visit` : undefined}
          chart={<BarChart data={t.daily.map((d) => d.pageviews)} color="#3b82f6" />}
        />
        <StatCard
          label="Bounce rate"
          value={t.bounceRate == null ? "—" : `${Math.round(t.bounceRate * 100)}%`}
        />
        <StatCard
          label="Avg visit"
          value={minutes == null ? "—" : minutes < 1 ? `${Math.round(minutes * 60)}s` : `${minutes.toFixed(1)}m`}
        />
      </div>
      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <Table
          head={["Top pages", "Views"]}
          rows={t.topPages.map((p) => [<span key="p" className="break-all">{p.x}</span>, count(p.y)])}
          empty="No pageviews in this period."
        />
        <Table
          head={["Top referrers", "Visits"]}
          rows={t.topReferrers.map((r) => [<span key="r" className="break-all">{r.x}</span>, count(r.y)])}
          empty="No referrers in this period."
        />
      </div>
      <Table
        head={["Product events", "Count"]}
        rows={t.events.map((e) => [<code key="e" className="text-xs">{e.x}</code>, count(e.y)])}
        empty="No custom events in this period."
      />
    </section>
  );
}

function AiSection({ ai, days }: { ai: AiUsage; days: number }) {
  const tokensTotal = ai.inputTokens + ai.outputTokens + ai.cacheReadTokens + ai.cacheWriteTokens;
  return (
    <section className="mb-10">
      <SectionHeading
        title="AI themes"
        note={
          <>
            Estimated from token counts at Anthropic list prices.{" "}
            <a
              href="https://platform.claude.com/usage"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-neutral-600 dark:hover:text-neutral-300"
            >
              Billed usage
            </a>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label={`Spend, ${days}d`}
          value={usd(ai.costUsd)}
          sub={ai.avgCostUsd != null ? `${usdPrecise(ai.avgCostUsd)} each` : undefined}
          chart={<BarChart data={ai.daily.map((d) => d.costUsd)} color="#d97706" />}
        />
        <StatCard
          label="Requests"
          value={count(ai.requests)}
          sub={ai.failed ? `${ai.failed} failed` : undefined}
          chart={<BarChart data={ai.daily.map((d) => d.requests)} color="#1a1a1a" />}
        />
        <StatCard
          label="Tokens"
          value={compact(tokensTotal)}
          sub={`${compact(ai.outputTokens)} out`}
        />
        <StatCard
          label="Cache hits"
          value={ai.cacheHitRate == null ? "—" : `${Math.round(ai.cacheHitRate * 100)}%`}
          sub={ai.avgDurationMs != null ? `${(ai.avgDurationMs / 1000).toFixed(1)}s avg` : undefined}
        />
      </div>
      {ai.untracked > 0 && (
        <p className="mb-4 text-xs text-neutral-400 dark:text-neutral-500">
          {count(ai.untracked)} {ai.untracked === 1 ? "request has" : "requests have"} no token data
          (made before cost tracking started, or interrupted), so they aren&apos;t in the spend.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Table
          head={["Model", "Requests", "Spend"]}
          rows={ai.byModel.map((m) => [
            <code key="m" className="text-xs">{m.model}</code>,
            count(m.requests),
            usd(m.costUsd),
          ])}
          empty="No requests in this period."
        />
        <Table
          head={["Top users", "Requests", "Spend"]}
          rows={ai.topUsers.map((u) => [
            <span key="u">
              {u.username}
              {u.admin && <span className="ml-1.5 text-xs text-neutral-400">admin</span>}
            </span>,
            count(u.requests),
            usd(u.costUsd),
          ])}
          empty="No requests in this period."
        />
      </div>
    </section>
  );
}

function DatabaseSection({ database }: { database: Section<Database> }) {
  const d = database.ok ? database.data : null;
  const act = d?.activity ?? null;
  const written = act ? act.inserted + act.updated + act.deleted : null;
  const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1)}%`);
  return (
    <section className="mb-10">
      <SectionHeading
        title="Database"
        note={
          <>
            Postgres on Neon, billed through Vercel.{" "}
            <a
              href="https://vercel.com/tiny-factories/~/usage"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-neutral-600 dark:hover:text-neutral-300"
            >
              Vercel usage
            </a>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label="Database size"
          value={d ? bytes(d.sizeBytes) : "—"}
          sub={d ? `${d.tables.length} tables` : undefined}
        />
        <StatCard
          label="Connections"
          value={d ? count(d.connections.total) : "—"}
          sub={
            d
              ? `${count(d.connections.active)} active${d.connections.max != null ? ` · max ${count(d.connections.max)}` : ""}`
              : undefined
          }
        />
        <StatCard
          label="Cache hits"
          value={pct(act?.cacheHitRate ?? null)}
          sub={act ? "served from memory" : undefined}
        />
        <StatCard
          label="Rows written"
          value={written == null ? "—" : compact(written)}
          sub={act?.since ? `since ${shortDate(act.since)}` : undefined}
        />
      </div>
      {act && (
        <p className="mb-4 text-xs text-neutral-400 dark:text-neutral-500">
          {count(act.inserted)} inserted, {count(act.updated)} updated, {count(act.deleted)} deleted across{" "}
          {count(act.commits)} transactions{act.since ? ` since ${shortDate(act.since)}` : ""}. Postgres resets
          these counters when the database restarts, which Neon does after idling.
        </p>
      )}
      {d ? (
        <Table
          head={["Largest tables", "Rows (est.)", "Size"]}
          rows={d.tables.map((t) => [
            <code key="t" className="text-xs">{t.name}</code>,
            t.rows == null ? "—" : count(t.rows),
            bytes(t.bytes),
          ])}
          empty="No tables."
        />
      ) : (
        <SectionError error={database.ok ? "No data" : database.error} />
      )}
    </section>
  );
}

/** Vercel Blob: loads on its own because a fresh scan lists every file (cached for 6 hours). */
function StorageSection() {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; error: string } | { status: "ok"; data: BlobUsageResult }
  >({ status: "loading" });
  const [rescanning, setRescanning] = useState(false);

  const load = (method: "GET" | "POST") =>
    fetch("/api/admin/usage/storage", { method, credentials: "same-origin" })
      .then(async (r) => {
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json.error || `Request failed (${r.status})`);
        setState({ status: "ok", data: json as BlobUsageResult });
      })
      .catch((e) => setState({ status: "error", error: e instanceof Error ? e.message : "Failed to load" }));

  useEffect(() => {
    load("GET");
  }, []);

  const rescan = () => {
    setRescanning(true);
    load("POST").finally(() => setRescanning(false));
  };

  const d = state.status === "ok" && state.data.configured ? state.data : null;
  const leftoverBytes = d
    ? d.leftovers.deletedSites.bytes + d.leftovers.unused.bytes + d.leftovers.other.bytes
    : 0;
  const leftoverFiles = d
    ? d.leftovers.deletedSites.files + d.leftovers.unused.files + d.leftovers.other.files
    : 0;

  return (
    <section className="mb-10" aria-busy={state.status === "loading" || rescanning}>
      <SectionHeading
        title="File storage (Blob)"
        note={
          d ? (
            <>
              Scanned {timeAgo(d.scannedAt)}.{" "}
              <button
                type="button"
                onClick={rescan}
                disabled={rescanning}
                className="underline underline-offset-2 hover:text-neutral-600 disabled:no-underline disabled:opacity-60 dark:hover:text-neutral-300"
              >
                {rescanning ? "Scanning…" : "Scan again"}
              </button>
            </>
          ) : undefined
        }
      />
      {state.status === "error" ? (
        <SectionError error={state.error} />
      ) : state.status === "ok" && !state.data.configured ? (
        <p className="text-xs text-neutral-400 dark:text-neutral-500">
          Blob storage isn&apos;t set up here (no <code>BLOB_READ_WRITE_TOKEN</code>). It shows on tiny.garden.
        </p>
      ) : (
        <>
          <div className={`mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4 ${d ? "" : "animate-pulse"}`}>
            <StatCard label="Stored" value={d ? bytes(d.totalBytes) : "—"} sub={d ? `${count(d.totalFiles)} files` : undefined} />
            <StatCard
              label="Per site"
              value={
                d && d.siteCount
                  ? bytes((d.totalBytes - d.leftovers.deletedSites.bytes - d.leftovers.other.bytes) / d.siteCount)
                  : "—"
              }
              sub={d ? `avg of ${count(d.siteCount)} sites` : undefined}
            />
            <StatCard
              label="Leftover files"
              value={d ? bytes(leftoverBytes) : "—"}
              sub={
                d
                  ? `${d.totalBytes ? `${Math.round((leftoverBytes / d.totalBytes) * 100)}% · ` : ""}${count(leftoverFiles)} files`
                  : undefined
              }
            />
            <StatCard
              label="Not checked yet"
              value={d ? count(d.unchecked.sites) : "—"}
              sub={d ? "sites, until rebuilt" : undefined}
            />
          </div>
          {d && (
            <>
              <ul className="mb-4 space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                <li>
                  <span className="tabular-nums">{bytes(d.leftovers.deletedSites.bytes)}</span> in{" "}
                  {count(d.leftovers.deletedSites.folders)} folders for sites that no longer exist (deleted, or the
                  subdomain or Are.na username changed).
                </li>
                <li>
                  <span className="tabular-nums">{bytes(d.leftovers.unused.bytes)}</span> in{" "}
                  {count(d.leftovers.unused.files)} pages and images that {count(d.leftovers.unused.sites)} sites no
                  longer use after a rebuild.
                </li>
                {d.leftovers.other.files > 0 && (
                  <li>
                    <span className="tabular-nums">{bytes(d.leftovers.other.bytes)}</span> in{" "}
                    {count(d.leftovers.other.files)} files in old-style folders no site uses any more.
                  </li>
                )}
                {d.unchecked.sites > 0 && (
                  <li className="text-neutral-400 dark:text-neutral-500">
                    Old images can only be spotted on sites built since this check was added; {count(d.unchecked.sites)}{" "}
                    sites ({bytes(d.unchecked.bytes)}) haven&apos;t been rebuilt yet. Their old pages are still
                    counted.
                  </li>
                )}
              </ul>
              <Table
                head={["Largest sites", "Files", "Unused", "Size"]}
                rows={d.sites.map((s) => [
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
            </>
          )}
        </>
      )}
    </section>
  );
}

function BuildsSection({ builds, days }: { builds: Builds; days: number }) {
  const fmt = (o: Record<string, number>) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${v} ${k}`)
      .join(", ") || "none";
  return (
    <section className="mb-10">
      <SectionHeading title="Builds" note="Builds started from the dashboard, CLI and API. Scheduled refreshes aren't logged here." />
      <div className="mb-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label={`Build requests, ${days}d`}
          value={count(builds.requests)}
          chart={<BarChart data={builds.daily.map((d) => d.count)} color="#3b82f6" />}
        />
        <StatCard label="Published sites" value={count(builds.publishedSites)} />
        <StatCard label="Sites failing to build" value={count(builds.failingSites)} />
      </div>
      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        By outcome: {fmt(builds.byStatus)}. By source: {fmt(builds.byTrigger)}.
      </p>
    </section>
  );
}

function UsageSkeleton() {
  const card = (key: number, chart: boolean) => (
    <div key={key} className="rounded border border-neutral-100 p-4 dark:border-neutral-800">
      <div className="h-3 w-14 rounded bg-neutral-200 dark:bg-neutral-800" />
      <div className="mt-2 h-8 w-16 rounded bg-neutral-200 dark:bg-neutral-800" />
      {chart && <div className="mt-3 h-16 w-full rounded bg-neutral-100 dark:bg-neutral-900" />}
    </div>
  );
  return (
    <div className="animate-pulse" aria-hidden>
      {[true, true, false].map((charts, s) => (
        <div key={s} className="mb-10">
          <div className="mb-3 h-4 w-24 rounded bg-neutral-200 dark:bg-neutral-800" />
          <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => card(i, charts && i < 2))}
          </div>
          <div className="h-40 rounded border border-neutral-100 dark:border-neutral-800" />
        </div>
      ))}
    </div>
  );
}

export default function AdminUsagePage() {
  const router = useRouter();
  const [range, setRange] = useState<Range>("30");
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetch(`/api/admin/usage?days=${range}`, { credentials: "same-origin" })
      .then(async (r) => {
        if (r.status === 401) return router.push("/login");
        if (r.status === 403) return router.push("/sites");
        if (!r.ok) throw new Error(`Request failed (${r.status})`);
        const json = (await r.json()) as UsageResponse;
        if (!cancelled) setData(json);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load usage");
      });
    return () => {
      cancelled = true;
    };
  }, [range, router]);

  const loading = !data || String(data.days) !== range;

  return (
    <main className={ADMIN_MAIN_CLASS} aria-busy={loading}>
      {data ? <AdminHeader current="usage" /> : <AdminHeaderSkeleton />}
      <div className="mb-8 flex items-center justify-between gap-4">
        <p className="text-sm text-neutral-500 dark:text-neutral-400">Costs and activity</p>
        <SegmentedControl<Range>
          segments={[
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
          ]}
          value={range}
          onChange={setRange}
          ariaLabel="Time range"
          className="w-[15rem] shrink-0"
          labelClassName="px-3 text-xs font-medium"
        />
      </div>

      {error ? (
        <SectionError error={error} />
      ) : !data ? (
        <UsageSkeleton />
      ) : (
        <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <TrafficSection traffic={data.traffic} days={data.days} />
          {data.ai.ok ? (
            <AiSection ai={data.ai.data} days={data.days} />
          ) : (
            <section className="mb-10">
              <SectionHeading title="AI themes" />
              <SectionError error={data.ai.error} />
            </section>
          )}
          <DatabaseSection database={data.database} />
          <StorageSection />
          {data.builds.ok ? (
            <BuildsSection builds={data.builds.data} days={data.days} />
          ) : (
            <section className="mb-10">
              <SectionHeading title="Builds" />
              <SectionError error={data.builds.error} />
            </section>
          )}
        </div>
      )}
    </main>
  );
}
