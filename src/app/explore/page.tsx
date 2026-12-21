import Link from "next/link";

import { ExploreGrid } from "@/components/explore-grid";
import { getExploreSites, type ExploreSite } from "@/lib/explore";
import { pageMetadata } from "@/lib/seo";
import { getTemplateDisplayNames } from "@/lib/template-display-names";

export const metadata = pageMetadata({
  title: "Explore",
  description:
    "Every site published with tiny.garden: Are.na channels turned into blogs, galleries, portfolios and more.",
  path: "/explore",
});

// The list changes when sites are published or rebuilt; a few minutes' delay is fine.
export const revalidate = 300;

export default async function ExplorePage() {
  const [sites, templateNames] = await Promise.all([
    getExploreSites().catch((): ExploreSite[] => []),
    getTemplateDisplayNames(),
  ]);
  const siteDomain = process.env.NEXT_PUBLIC_SITE_DOMAIN || "tiny.garden";

  return (
    <main className="mx-auto min-h-screen w-full min-w-0 max-w-6xl px-4 py-16 font-sans text-neutral-900 dark:text-neutral-100">
      <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-lg font-medium text-neutral-950 dark:text-neutral-50">Explore</h1>
          <p className="mt-1 max-w-xl text-xs text-neutral-400 dark:text-neutral-500">
            Sites people have made from their Are.na channels with tiny.garden. Don&apos;t want yours
            here? Turn on <span className="whitespace-nowrap">Hide from Explore</span> in your
            site&apos;s settings.
          </p>
        </div>
        <Link
          href="/site/new"
          className="inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded border border-neutral-200 px-3 py-1.5 text-sm transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800/80"
        >
          Make your own
        </Link>
      </div>

      {sites.length === 0 ? (
        <p className="rounded border border-dashed border-neutral-200 px-4 py-12 text-center text-sm text-neutral-400 dark:border-neutral-800 dark:text-neutral-500">
          No published sites yet.
        </p>
      ) : (
        <ExploreGrid sites={sites} templateNames={templateNames} siteDomain={siteDomain} />
      )}
    </main>
  );
}
