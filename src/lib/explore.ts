import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/** Shared by /explore and the homepage's featured sites. */
export const EXPLORE_LISTED = {
  published: true,
  noindex: false,
  showOnExplore: true,
  blobUrl: { not: null },
} satisfies Prisma.SiteWhereInput;

export type ExploreSite = {
  id: string;
  subdomain: string;
  channelTitle: string;
  template: string;
  featured: boolean;
  arenaUsername: string;
  /** ISO dates */
  createdAt: string;
  updatedAt: string;
};

/**
 * Sites listed on /explore: published, built at least once (so the link doesn't 404), and
 * not opted out. Owners opt out with "Hide from Explore"; "Hide from search engines" also
 * keeps a site off, since /explore's links are crawlable.
 */
export async function getExploreSites(): Promise<ExploreSite[]> {
  const sites = await prisma.site.findMany({
    where: EXPLORE_LISTED,
    orderBy: [{ lastBuiltAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      subdomain: true,
      channelTitle: true,
      template: true,
      featured: true,
      createdAt: true,
      lastBuiltAt: true,
      user: { select: { arenaUsername: true } },
    },
  });
  return sites.map((s) => ({
    id: s.id,
    subdomain: s.subdomain,
    channelTitle: s.channelTitle,
    template: s.template,
    featured: s.featured,
    arenaUsername: s.user.arenaUsername,
    createdAt: s.createdAt.toISOString(),
    updatedAt: (s.lastBuiltAt ?? s.createdAt).toISOString(),
  }));
}

export type ExploreSort = "updated" | "newest" | "az";

/** Search, filter and sort for the Explore grid (pure, shared by client and tests). */
export function filterExploreSites(
  sites: ExploreSite[],
  opts: { query: string; template: string; sort: ExploreSort; templateNames: Record<string, string> }
): ExploreSite[] {
  const q = opts.query.trim().toLowerCase();
  const out = sites.filter((s) => {
    if (opts.template !== "all" && s.template !== opts.template) return false;
    if (!q) return true;
    return [s.channelTitle, s.subdomain, s.arenaUsername, opts.templateNames[s.template] ?? s.template]
      .join(" ")
      .toLowerCase()
      .includes(q.replace(/^@/, ""));
  });
  const by = {
    updated: (a: ExploreSite, b: ExploreSite) => b.updatedAt.localeCompare(a.updatedAt),
    newest: (a: ExploreSite, b: ExploreSite) => b.createdAt.localeCompare(a.createdAt),
    az: (a: ExploreSite, b: ExploreSite) =>
      a.channelTitle.localeCompare(b.channelTitle, "en", { sensitivity: "base" }),
  }[opts.sort];
  return [...out].sort(by);
}
