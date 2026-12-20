import { NextRequest, NextResponse } from "next/server";
import { servedSiteSecurityHeaders } from "@/lib/user-content-headers";
import { SITE_CACHE_CONTROL, tagSiteResponse } from "@/lib/site-cache";
import { blobUrlForSiblingSiteFile } from "@/lib/site-static-html";
import { configuredSiteDomain, requestHostname } from "@/lib/hosts";
import { SITE_BASE_PLACEHOLDER, siteRobotsTxt, siteSitemapXml } from "@/lib/site-seo";

export interface ServableSite {
  subdomain: string;
  blobUrl: string;
  customDomain: string | null;
  domainVerified: boolean;
  lastBuiltAt: Date | null;
  noindex: boolean;
  allowAiTraining: boolean;
}

function scheme(): string {
  return process.env.NODE_ENV === "production" ? "https" : "http";
}

/** The one URL search engines should index: the verified custom domain, else the subdomain. */
export function canonicalSiteOrigin(site: ServableSite): string {
  if (site.customDomain && site.domainVerified) return `https://${site.customDomain}`;
  return `${scheme()}://${site.subdomain}.${configuredSiteDomain()}`;
}

function requestOrigin(req: NextRequest): string {
  const rawHost = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "")
    .split(",")[0]
    .trim();
  return `${scheme()}://${rawHost || requestHostname(req.headers)}`;
}

async function fetchBlob(site: ServableSite, filename: string): Promise<Response | null> {
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  const url = filename === "index.html" ? site.blobUrl : blobUrlForSiblingSiteFile(site.blobUrl, filename);
  const res = await fetch(url, { headers: blobToken ? { Authorization: `Bearer ${blobToken}` } : {} });
  return res.ok && res.body ? res : null;
}

/**
 * Serve one file of a published, blob-backed site: HTML pages (streamed), plus robots.txt,
 * sitemap.xml, feed.xml and llms.txt (small, generated/filled per request host). All CDN-cached and
 * tagged so rebuilds/domain changes purge them.
 */
export async function serveSiteFile(
  req: NextRequest,
  site: ServableSite,
  filename: string
): Promise<NextResponse> {
  const notFound = () => new NextResponse("Not found", { status: 404 });
  const canonical = canonicalSiteOrigin(site);
  const common: Record<string, string> = {
    ...servedSiteSecurityHeaders(req.headers),
    "Cache-Control": SITE_CACHE_CONTROL,
    ...(site.noindex ? { "X-Robots-Tag": "noindex" } : {}),
  };

  if (filename === "robots.txt") {
    await tagSiteResponse(site.subdomain);
    return new NextResponse(siteRobotsTxt(requestOrigin(req), site), {
      headers: { ...common, "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (filename === "sitemap.xml") {
    const res = await fetchBlob(site, "index.html");
    if (!res) return notFound();
    await tagSiteResponse(site.subdomain);
    return new NextResponse(siteSitemapXml(requestOrigin(req), await res.text(), site.lastBuiltAt), {
      headers: { ...common, "Content-Type": "application/xml; charset=utf-8" },
    });
  }

  if (filename === "feed.xml" || filename === "llms.txt") {
    const res = await fetchBlob(site, filename);
    if (!res) return notFound(); // sites built before these files existed
    await tagSiteResponse(site.subdomain);
    const body = (await res.text()).split(SITE_BASE_PLACEHOLDER).join(canonical);
    return new NextResponse(body, {
      headers: {
        ...common,
        "Content-Type":
          filename === "feed.xml" ? "application/rss+xml; charset=utf-8" : "text/plain; charset=utf-8",
      },
    });
  }

  const res = await fetchBlob(site, filename);
  if (!res) return notFound();
  await tagSiteResponse(site.subdomain);
  const etag = res.headers.get("etag");
  const pagePath = filename === "index.html" ? "/" : `/${filename}`;
  return new NextResponse(res.body, {
    headers: {
      ...common,
      "Content-Type": "text/html; charset=utf-8",
      // Canonical as a header so it follows the *current* custom-domain state without a rebuild.
      Link: `<${canonical}${pagePath}>; rel="canonical"`,
      ...(etag ? { ETag: etag } : {}),
    },
  });
}
