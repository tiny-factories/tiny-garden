"use client";

import { ArrowUpRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { SearchInput } from "@/components/search-input";
import { filterExploreSites, type ExploreSite, type ExploreSort } from "@/lib/explore";
import { SITES_GRID_CLASS } from "@/lib/site-card-grid";
import { templateDisplayNameFallback } from "@/lib/template-display-name-fallback";
import { USER_CONTENT_IFRAME_SANDBOX } from "@/lib/user-content-headers";

/** Cards added per batch while scrolling (each card is a live iframe, so keep batches small). */
const PAGE_SIZE = 24;

const selectClass =
  "h-9 shrink-0 rounded border border-neutral-200 bg-white px-2 text-sm text-neutral-700 outline-none focus:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-300 dark:focus:border-neutral-500";

export function ExploreGrid({
  sites,
  templateNames,
  siteDomain,
}: {
  sites: ExploreSite[];
  templateNames: Record<string, string>;
  siteDomain: string;
}) {
  const [query, setQuery] = useState("");
  const [template, setTemplate] = useState("all");
  const [sort, setSort] = useState<ExploreSort>("updated");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const label = (slug: string) => templateNames[slug] ?? templateDisplayNameFallback(slug);

  // Only offer templates that at least one listed site uses, with counts.
  const templateOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of sites) counts.set(s.template, (counts.get(s.template) ?? 0) + 1);
    return [...counts.entries()]
      .map(([slug, n]) => ({ slug, n, name: templateNames[slug] ?? templateDisplayNameFallback(slug) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [sites, templateNames]);

  const results = useMemo(
    () => filterExploreSites(sites, { query, template, sort, templateNames }),
    [sites, query, template, sort, templateNames]
  );
  const shown = results.slice(0, limit);
  const hasMore = results.length > limit;

  // Load the next batch as the end of the grid nears the viewport. Re-subscribing after
  // each batch means a tall screen keeps filling until the sentinel is out of view.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + PAGE_SIZE);
      },
      { rootMargin: "0px 0px 1200px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, limit]);

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE_SIZE);
          }}
          placeholder="Search sites, makers, templates…"
          aria-label="Search sites"
          className="sm:!flex-1"
        />
        <div className="flex gap-3">
          <select
            value={template}
            onChange={(e) => {
              setTemplate(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            aria-label="Filter by template"
            className={`${selectClass} flex-1 sm:flex-none`}
          >
            <option value="all">All templates</option>
            {templateOptions.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name} ({t.n})
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as ExploreSort)}
            aria-label="Sort sites"
            className={`${selectClass} flex-1 sm:flex-none`}
          >
            <option value="updated">Recently updated</option>
            <option value="newest">Newest</option>
            <option value="az">A–Z</option>
          </select>
        </div>
      </div>

      <p className="mb-4 text-xs text-neutral-400 dark:text-neutral-500" aria-live="polite">
        {results.length === sites.length
          ? `${sites.length} sites`
          : `${results.length} of ${sites.length} sites`}
      </p>

      {results.length === 0 ? (
        <p className="rounded border border-dashed border-neutral-200 px-4 py-12 text-center text-sm text-neutral-400 dark:border-neutral-800 dark:text-neutral-500">
          No sites match that search.
        </p>
      ) : (
        <ul className={SITES_GRID_CLASS}>
          {shown.map((s) => {
            const href = `https://${s.subdomain}.${siteDomain}`;
            return (
              <li
                key={s.id}
                className="group/card overflow-hidden rounded border border-neutral-200 dark:border-neutral-700"
              >
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/preview relative block aspect-[16/10] overflow-hidden bg-neutral-50 dark:bg-neutral-900"
                  aria-label={`Open ${s.channelTitle} (${s.subdomain}.${siteDomain}) in a new tab`}
                >
                  {/* The live site at desktop width, scaled to fit the card. */}
                  <iframe
                    src={href}
                    sandbox={USER_CONTENT_IFRAME_SANDBOX}
                    loading="lazy"
                    tabIndex={-1}
                    aria-hidden
                    title=""
                    className="pointer-events-none absolute inset-0 h-[300%] w-[300%] origin-top-left scale-[0.3333]"
                  />
                  <span className="absolute inset-0 z-10 transition-colors group-hover/preview:bg-black/5" aria-hidden />
                  {s.featured && (
                    <span className="absolute left-2 top-2 z-20 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-neutral-600 shadow-sm ring-1 ring-neutral-200/80 backdrop-blur dark:bg-neutral-900/90 dark:text-neutral-300 dark:ring-neutral-700/80">
                      Featured
                    </span>
                  )}
                  <span
                    className="absolute right-2 top-2 z-20 inline-flex rounded-md bg-white/90 p-1.5 text-neutral-700 opacity-0 shadow-sm ring-1 ring-neutral-200/80 backdrop-blur transition-opacity group-hover/preview:opacity-100 dark:bg-neutral-900/90 dark:text-neutral-200 dark:ring-neutral-700/80"
                    aria-hidden
                  >
                    <ArrowUpRight className="size-3.5" strokeWidth={2} />
                  </span>
                </a>
                <div className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">
                      <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline underline-offset-2">
                        {s.channelTitle}
                      </a>
                    </h2>
                    <p className="truncate text-xs text-neutral-400 dark:text-neutral-500">
                      <a
                        href={`https://www.are.na/${encodeURIComponent(s.arenaUsername)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-neutral-600 dark:hover:text-neutral-300"
                      >
                        @{s.arenaUsername}
                      </a>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTemplate(s.template);
                      setLimit(PAGE_SIZE);
                    }}
                    title={`Show only ${label(s.template)} sites`}
                    className="shrink-0 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400 transition-colors hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-300"
                  >
                    {label(s.template)}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <div ref={sentinelRef} className="mt-8 flex justify-center">
          {/* Fallback if the observer doesn't fire (e.g. very old browsers). */}
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
            className="text-xs text-neutral-400 transition-colors hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-300"
          >
            Loading more sites…
          </button>
        </div>
      )}
    </>
  );
}
