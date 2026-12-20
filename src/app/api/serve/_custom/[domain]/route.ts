import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { servedSiteSecurityHeaders } from "@/lib/user-content-headers";
import { SITE_CACHE_CONTROL, tagSiteResponse } from "@/lib/site-cache";
import {
  blobUrlForSiblingSiteFile,
  filenameFromServePath,
  filenameFromVisitorPath,
} from "@/lib/site-static-html";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ domain: string }> }
) {
  const { domain } = await params;
  const servePrefix = `/api/serve/_custom/${domain}`;
  const visitorPath = req.headers.get("x-tiny-garden-site-path");
  const requestedName =
    visitorPath !== null
      ? filenameFromVisitorPath(visitorPath)
      : filenameFromServePath(req.nextUrl.pathname, servePrefix);
  if (requestedName === null) {
    return new NextResponse("Not found", { status: 404 });
  }

  const site = await prisma.site.findUnique({
    where: { customDomain: domain },
    select: { blobUrl: true, published: true, domainVerified: true, subdomain: true },
  });

  if (!site?.published || !site.domainVerified) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (site.blobUrl) {
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    const targetUrl =
      requestedName === "index.html"
        ? site.blobUrl
        : blobUrlForSiblingSiteFile(site.blobUrl, requestedName);

    const res = await fetch(targetUrl, {
      headers: blobToken ? { Authorization: `Bearer ${blobToken}` } : {},
    });
    if (!res.ok || !res.body) return new NextResponse("Not found", { status: 404 });

    // Cached at the CDN and purged by tag when the site is rebuilt/unpublished/deleted.
    await tagSiteResponse(site.subdomain);
    const etag = res.headers.get("etag");
    return new NextResponse(res.body, {
      headers: {
        ...servedSiteSecurityHeaders(req.headers),
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": SITE_CACHE_CONTROL,
        ...(etag ? { ETag: etag } : {}),
      },
    });
  }

  return new NextResponse("Not found", { status: 404 });
}
