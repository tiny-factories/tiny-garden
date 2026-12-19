/**
 * Files a site host may request: pages emitted by the build (index + Directory/Feature Requests
 * block pages), the build's RSS feed and llms.txt, and robots/sitemap generated at serve time.
 */
const ALLOWED_SITE_HTML = /^(index\.html|block-\d+\.html|feed\.xml|llms\.txt|robots\.txt|sitemap\.xml)$/;

/**
 * Resolve HTML filename from the visitor path on the wildcard host (e.g. `/`, `/block-7.html`).
 * Used when the proxy (src/proxy.ts) forwards `x-tiny-garden-site-path` because `nextUrl.pathname` in the
 * handler may still reflect the public URL (`/`) after a rewrite.
 */
export function filenameFromVisitorPath(visitorPath: string): string | null {
  const p = visitorPath.trim() || "/";
  if (p === "/" || p === "") return "index.html";
  const name = p.replace(/^\//, "").split("/")[0] || "";
  if (!name) return "index.html";
  if (!ALLOWED_SITE_HTML.test(name)) return null;
  return name;
}

/**
 * Given the blob URL for index.html, return the URL for another file in the same folder.
 */
export function blobUrlForSiblingSiteFile(indexBlobUrl: string, filename: string): string {
  const u = new URL(indexBlobUrl);
  const segments = u.pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    u.pathname = `/${filename}`;
    return u.toString();
  }
  segments[segments.length - 1] = filename;
  u.pathname = `/${segments.join("/")}`;
  return u.toString();
}
