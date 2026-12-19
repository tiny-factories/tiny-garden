import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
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
  { params }: { params: Promise<{ subdomain: string }> }
) {
  const { subdomain } = await params;
  const servePrefix = `/api/serve/${subdomain}`;
  const visitorPath = req.headers.get("x-tiny-garden-site-path");
  const requestedName =
    visitorPath !== null
      ? filenameFromVisitorPath(visitorPath)
      : filenameFromServePath(req.nextUrl.pathname, servePrefix);
  if (requestedName === null) {
    return new NextResponse("Not found", { status: 404 });
  }

  // Check if site exists and is published
  const site = await prisma.site.findUnique({
    where: { subdomain },
    select: { blobUrl: true, published: true },
  });

  if (!site?.published) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (site?.blobUrl) {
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
    await tagSiteResponse(subdomain);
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

  // Fallback: serve from local filesystem (dev)
  const generatedDir = path.join(process.cwd(), "generated", subdomain);

  let filePath = `/${requestedName}`;
  const fullPath = path.join(generatedDir, filePath);

  if (!fullPath.startsWith(generatedDir)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  try {
    const content = await fs.readFile(fullPath);
    const ext = path.extname(fullPath);
    const contentTypes: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css",
      ".js": "application/javascript",
      ".json": "application/json",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".svg": "image/svg+xml",
    };

    return new NextResponse(content, {
      headers: {
        ...servedSiteSecurityHeaders(req.headers),
        "Content-Type": contentTypes[ext] || "application/octet-stream",
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
