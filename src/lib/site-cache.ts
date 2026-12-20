import { addCacheTag, dangerouslyDeleteByTag, invalidateByTag } from "@vercel/functions";

/**
 * CDN cache control for generated sites. Serve responses are cached at the edge
 * (`s-maxage`) and tagged per site; anything that changes what a site serves (build,
 * publish/unpublish, delete, domain change) invalidates the tag. Both calls are no-ops
 * outside Vercel.
 */
export function siteCacheTag(subdomain: string): string {
  return `site:${subdomain}`;
}

export const SITE_CACHE_CONTROL = "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400";

export async function tagSiteResponse(subdomain: string): Promise<void> {
  await addCacheTag(siteCacheTag(subdomain)).catch(() => {});
}

/**
 * `hard` deletes cached copies outright (unpublish/delete: the old page must not be served
 * even once more). Otherwise entries are marked stale and refreshed in the background (rebuild).
 */
export async function purgeSiteCache(
  subdomain: string | null | undefined,
  opts: { hard?: boolean } = {}
): Promise<void> {
  if (!subdomain) return;
  const tag = siteCacheTag(subdomain);
  await (opts.hard ? dangerouslyDeleteByTag(tag) : invalidateByTag(tag)).catch((err) => {
    console.warn(`[site-cache] invalidate failed site=${subdomain}`, err);
  });
}
