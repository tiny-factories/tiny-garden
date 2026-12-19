import { NextRequest, NextResponse } from "next/server";

/**
 * Strictly verify the URL points at our Vercel Blob store. A substring check is
 * not enough: `http://169.254.169.254/?vercel-storage.com` or
 * `http://vercel-storage.com.attacker.com/` would pass it, letting an attacker
 * proxy server-side requests (SSRF) and exfiltrate the blob bearer token.
 */
function isAllowedBlobUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (!(host === "vercel-storage.com" || host.endsWith(".vercel-storage.com"))) return false;
  // Only mirrored build assets — never site HTML (e.g. an unpublished site's index.html).
  return MIRRORED_ASSET_PATH.test(parsed.pathname);
}

/** Matches `blobPath` in src/lib/build.ts: users/<user>/sites/<sub>/assets/<hash><ext> */
const MIRRORED_ASSET_PATH = /^\/users\/[^/]+\/sites\/[^/]+\/assets\/[^/]+$/;

/**
 * Assets are served from the app origin, so never let one render as an active document:
 * - media types render inline (an <img>/<video> ignores the CSP below),
 * - PDFs render inline (Chrome's viewer refuses sandboxed documents),
 * - everything else (HTML, XML, JS, unknown) is forced to download as an opaque type.
 */
const INLINE_MEDIA = /^(image|video|audio|font)\//;
const ASSET_CSP = "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox";

function assetResponseHeaders(upstreamType: string): Record<string, string> {
  const type = upstreamType.split(";")[0].trim().toLowerCase();
  const base: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    // Content-addressed blob paths never change: cache everywhere, forever.
    "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
  };
  if (type === "application/pdf") {
    return { ...base, "Content-Type": "application/pdf" };
  }
  if (INLINE_MEDIA.test(type)) {
    return { ...base, "Content-Type": upstreamType, "Content-Security-Policy": ASSET_CSP };
  }
  return {
    ...base,
    "Content-Type": "application/octet-stream",
    "Content-Disposition": "attachment",
    "Content-Security-Policy": ASSET_CSP,
  };
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  if (!url) return new NextResponse("Missing url", { status: 400 });

  // Only allow fetching mirrored assets from our blob store (exact host match, not substring).
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (!blobToken || !isAllowedBlobUrl(url)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${blobToken}` },
    });
    if (!res.ok || !res.body) return new NextResponse("Not found", { status: 404 });

    const contentType = res.headers.get("content-type") || "application/octet-stream";
    return new NextResponse(res.body, { headers: assetResponseHeaders(contentType) });
  } catch {
    return new NextResponse("Error", { status: 500 });
  }
}
