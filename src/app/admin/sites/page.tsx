"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { FeaturedToggleButton } from "@/components/featured-toggle-button";
import { PublishStatusBadge } from "@/components/publish-status-badge";
import { SearchInput } from "@/components/search-input";
import { ADMIN_MAIN_CLASS } from "@/lib/admin-layout";

interface Site {
  id: string;
  subdomain: string;
  channelTitle: string;
  channelSlug: string;
  template: string;
  published: boolean;
  featured: boolean;
  lastBuiltAt: string | null;
  lastBuildError: string | null;
  createdAt: string;
  updatedAt: string;
  arenaUsername: string;
}

function timeAgo(dateStr: string): string {
  const seconds = Math.floor(
    (Date.now() - new Date(dateStr).getTime()) / 1000
  );
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

type StatusFilter = "all" | "published" | "draft" | "error";

/*
 * The skeleton below renders the same header, toolbar and table (fixed column
 * widths, same row padding and line heights) as the loaded page so nothing moves
 * when data arrives. If you change a column or row here, change both.
 */
const SKELETON_ROWS = 8;

const BONE = "animate-pulse rounded bg-neutral-100 dark:bg-neutral-800";
const BONE_SOFT = "animate-pulse rounded bg-neutral-50 dark:bg-neutral-900";

const TABLE_WRAP_CLASS =
  "overflow-x-auto rounded border border-neutral-100 dark:border-neutral-800";
const TABLE_CLASS = "w-full min-w-[760px] table-fixed text-sm";
const TH_CLASS =
  "px-3 py-2 text-left text-xs font-medium text-neutral-400 dark:text-neutral-500";
const ROW_CLASS =
  "border-b border-neutral-50 last:border-0 dark:border-neutral-800/80";
const TD_CLASS = "px-3 py-2.5 align-middle";

const COLUMNS: { label: string; width?: string; align?: "right" }[] = [
  { label: "Site" },
  { label: "Owner", width: "w-28" },
  { label: "Template", width: "w-24" },
  { label: "Status", width: "w-24" },
  { label: "Created", width: "w-28" },
  { label: "Last built", width: "w-24" },
  { label: "Rebuild", width: "w-20", align: "right" },
  { label: "Featured", width: "w-24", align: "right" },
];

function TableHead() {
  return (
    <>
      <colgroup>
        {COLUMNS.map((c) => (
          <col key={c.label} className={c.width} />
        ))}
      </colgroup>
      <thead>
        <tr className="border-b border-neutral-100 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900">
          {COLUMNS.map((c) => (
            <th
              key={c.label}
              className={`${TH_CLASS} ${c.align === "right" ? "text-right" : ""}`}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
    </>
  );
}

function PageHeader({ summary }: { summary: ReactNode }) {
  return (
    <div className="mb-8">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-lg font-medium">All sites</h1>
        <Link
          href="/admin"
          className="text-sm text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300"
        >
          Admin
        </Link>
      </div>
      <div className="mt-1 flex h-4 items-center text-xs text-neutral-400 dark:text-neutral-500">
        {summary}
      </div>
    </div>
  );
}

const SELECT_CLASS =
  "h-9 shrink-0 rounded border border-neutral-200 bg-white pl-3 text-sm text-neutral-600 outline-none transition-colors focus:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-400 dark:focus:border-neutral-500";
const TOOLBAR_CLASS =
  "mb-6 flex w-full min-w-0 flex-col gap-3 sm:flex-row sm:items-center";
const FEATURED_LABEL_CLASS =
  "flex h-9 shrink-0 cursor-pointer items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400";

function AdminSitesSkeleton() {
  return (
    <main
      className={ADMIN_MAIN_CLASS}
      aria-busy="true"
      aria-label="Loading all sites"
    >
      <PageHeader summary={<div className={`h-3 w-64 max-w-full ${BONE_SOFT}`} />} />

      <div className={TOOLBAR_CLASS} aria-hidden>
        <SearchInput
          disabled
          tabIndex={-1}
          placeholder="Search sites..."
          className="pointer-events-none"
        />
        <select disabled tabIndex={-1} className={`${SELECT_CLASS} pointer-events-none`}>
          <option>All status</option>
        </select>
        <label className={`${FEATURED_LABEL_CLASS} pointer-events-none`}>
          <input type="checkbox" disabled className="rounded" />
          Featured only
        </label>
      </div>

      <div className={TABLE_WRAP_CLASS}>
        <table className={TABLE_CLASS}>
          <TableHead />
          <tbody>
            {Array.from({ length: SKELETON_ROWS }).map((_, r) => (
              <tr key={r} className={ROW_CLASS}>
                {/* Site: title (20px line) + subdomain (16px line) */}
                <td className={TD_CLASS}>
                  <div className="flex h-5 items-center">
                    <div
                      className={`h-3.5 ${BONE}`}
                      style={{ width: `${45 + ((r * 17) % 35)}%` }}
                    />
                  </div>
                  <div className="flex h-4 items-center">
                    <div
                      className={`h-3 ${BONE_SOFT}`}
                      style={{ width: `${55 + ((r * 23) % 30)}%` }}
                    />
                  </div>
                </td>
                <td className={TD_CLASS}>
                  <div className={`h-3 w-16 ${BONE}`} />
                </td>
                <td className={TD_CLASS}>
                  <div className={`h-3 w-12 ${BONE}`} />
                </td>
                <td className={TD_CLASS}>
                  <div className={`h-5 w-16 ${BONE_SOFT}`} />
                </td>
                <td className={TD_CLASS}>
                  <div className={`h-3 w-20 ${BONE}`} />
                </td>
                <td className={TD_CLASS}>
                  <div className={`h-3 w-12 ${BONE}`} />
                </td>
                <td className={TD_CLASS}>
                  <div className={`ml-auto h-5 w-14 ${BONE}`} />
                </td>
                <td className={TD_CLASS}>
                  <div className={`ml-auto h-5 w-16 ${BONE_SOFT}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

export default function AdminSitesPage() {
  const router = useRouter();
  const [sites, setSites] = useState<Site[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<Record<string, boolean>>({});
  const [rebuilding, setRebuilding] = useState<Record<string, boolean>>({});
  const [rebuildError, setRebuildError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<StatusFilter>("all");
  const [filterFeatured, setFilterFeatured] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetch("/api/admin/sites")
      .then((r) => {
        if (r.status === 403) {
          router.push("/sites");
          return [];
        }
        return r.json();
      })
      .then(setSites)
      .finally(() => setLoading(false));
  }, [router]);

  async function toggleFeatured(siteId: string, featured: boolean) {
    setToggling((t) => ({ ...t, [siteId]: true }));
    const res = await fetch("/api/admin/feature", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId, featured }),
    });
    if (res.ok) {
      setSites(
        sites.map((s) =>
          s.id === siteId ? { ...s, featured } : s
        )
      );
    }
    setToggling((t) => ({ ...t, [siteId]: false }));
  }

  async function rebuildSite(siteId: string) {
    setRebuildError(null);
    setRebuilding((r) => ({ ...r, [siteId]: true }));
    try {
      const res = await fetch(`/api/admin/sites/${siteId}/build`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRebuildError(
          typeof data.error === "string" ? data.error : "Rebuild failed"
        );
        setSites((prev) =>
          prev.map((s) => {
            if (s.id !== siteId) return s;
            const err =
              typeof data.lastBuildError === "string"
                ? data.lastBuildError
                : typeof data.error === "string"
                  ? data.error
                  : s.lastBuildError;
            return {
              ...s,
              lastBuildError: err ?? s.lastBuildError,
              ...(typeof data.lastBuiltAt === "string"
                ? { lastBuiltAt: data.lastBuiltAt }
                : {}),
              ...(typeof data.published === "boolean"
                ? { published: data.published }
                : {}),
            };
          })
        );
        return;
      }
      setSites((prev) =>
        prev.map((s) =>
          s.id === siteId
            ? {
                ...s,
                published:
                  typeof data.published === "boolean" ? data.published : true,
                lastBuildError:
                  data.lastBuildError === null || data.lastBuildError === undefined
                    ? null
                    : typeof data.lastBuildError === "string"
                      ? data.lastBuildError
                      : s.lastBuildError,
                ...(typeof data.lastBuiltAt === "string"
                  ? { lastBuiltAt: data.lastBuiltAt }
                  : {}),
              }
            : s
        )
      );
    } finally {
      setRebuilding((r) => ({ ...r, [siteId]: false }));
    }
  }

  const filtered = sites.filter((s) => {
    if (filterStatus === "published" && (!s.published || s.lastBuildError))
      return false;
    if (filterStatus === "draft" && (s.published || s.lastBuildError))
      return false;
    if (filterStatus === "error" && !s.lastBuildError) return false;
    if (filterFeatured && !s.featured) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        s.subdomain.toLowerCase().includes(q) ||
        s.channelTitle.toLowerCase().includes(q) ||
        s.arenaUsername.toLowerCase().includes(q) ||
        s.template.toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (loading) {
    return <AdminSitesSkeleton />;
  }

  const publishedLiveCount = sites.filter(
    (s) => s.published && !s.lastBuildError
  ).length;
  const buildErrorCount = sites.filter((s) => s.lastBuildError).length;
  const featuredCount = sites.filter((s) => s.featured).length;

  return (
    <main className={ADMIN_MAIN_CLASS}>
      <PageHeader
        summary={
          <p>
            {sites.length} total &middot; {publishedLiveCount} published
            {buildErrorCount > 0
              ? ` · ${buildErrorCount} build error${buildErrorCount === 1 ? "" : "s"}`
              : ""}{" "}
            &middot; {featuredCount} featured
          </p>
        }
      />

      <div className={TOOLBAR_CLASS}>
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search sites..."
          aria-label="Search sites"
        />
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as StatusFilter)}
          aria-label="Filter by status"
          className={SELECT_CLASS}
        >
          <option value="all">All status</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="error">Build error</option>
        </select>
        <label className={FEATURED_LABEL_CLASS}>
          <input
            type="checkbox"
            checked={filterFeatured}
            onChange={(e) => setFilterFeatured(e.target.checked)}
            className="rounded"
          />
          Featured only
        </label>
      </div>

      {rebuildError && (
        <p className="text-xs text-red-600 mb-3" role="alert">
          {rebuildError}
        </p>
      )}

      <div className={TABLE_WRAP_CLASS}>
        <table className={TABLE_CLASS}>
          <TableHead />
          <tbody>
            {filtered.map((site) => (
              <tr
                key={site.id}
                className={`${ROW_CLASS} hover:bg-neutral-50 dark:hover:bg-neutral-900/80`}
              >
                <td className={TD_CLASS}>
                  <p className="truncate font-medium" title={site.channelTitle}>
                    {site.channelTitle}
                  </p>
                  <p className="truncate text-xs text-neutral-400 dark:text-neutral-500">
                    {site.subdomain}.tiny.garden
                  </p>
                </td>
                <td className={`${TD_CLASS} truncate text-xs text-neutral-500 dark:text-neutral-400`}>
                  {site.arenaUsername}
                </td>
                <td className={`${TD_CLASS} truncate text-xs text-neutral-500 dark:text-neutral-400`}>
                  {site.template}
                </td>
                <td className={TD_CLASS}>
                  {site.lastBuildError ? (
                    <span
                      className="inline-block text-[10px] px-1.5 py-0.5 rounded border border-red-200/90 bg-red-50 font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/45 dark:text-red-300"
                      title={site.lastBuildError}
                    >
                      Build error
                    </span>
                  ) : (
                    <PublishStatusBadge
                      published={site.published}
                      size="compact"
                      labelFormat="title"
                    />
                  )}
                </td>
                <td className={`${TD_CLASS} text-xs text-neutral-400 dark:text-neutral-500`}>
                  {formatDate(site.createdAt)}
                </td>
                <td className={`${TD_CLASS} text-xs text-neutral-400 dark:text-neutral-500`}>
                  {site.lastBuiltAt ? timeAgo(site.lastBuiltAt) : "Never"}
                </td>
                <td className={`${TD_CLASS} text-right`}>
                  <button
                    type="button"
                    onClick={() => rebuildSite(site.id)}
                    disabled={!!rebuilding[site.id]}
                    className="text-[10px] px-2 py-0.5 rounded transition-colors disabled:opacity-50 bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:bg-neutral-800 dark:hover:bg-neutral-700"
                  >
                    {rebuilding[site.id] ? "…" : "Rebuild"}
                  </button>
                </td>
                <td className={`${TD_CLASS} text-right`}>
                  <FeaturedToggleButton
                    featured={site.featured}
                    disabled={!!toggling[site.id]}
                    onClick={() => toggleFeatured(site.id, !site.featured)}
                    size="compact"
                  />
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={COLUMNS.length}
                  className="px-3 py-8 text-center text-sm text-neutral-400 dark:text-neutral-500"
                >
                  {sites.length === 0 ? "No sites yet." : "No sites match your filters."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
