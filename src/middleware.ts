import { NextRequest, NextResponse } from "next/server";
import {
  parseSessionCookie,
  SESSION_COOKIE_NAME,
} from "@/lib/session-crypto";
import { sessionCookieBaseOptions } from "@/lib/session-cookie-options";
import {
  configuredSiteDomain,
  isAppHostname,
  requestHostname,
  wildcardSiteSubdomain,
} from "@/lib/hosts";
import { USER_CONTENT_SANDBOX_CSP } from "@/lib/user-content-headers";
import { NOINDEX_PATH } from "@/lib/seo";

/** App-origin paths whose response body is user-generated HTML. */
const USER_HTML_PATH = /^\/api\/(templates\/preview|sites\/[^/]+\/preview)/;

/** Security headers for app-origin responses (pages + API). */
function withAppSecurityHeaders(res: NextResponse, pathname: string): NextResponse {
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // Clickjacking: only the app itself may frame app pages (e.g. preview iframes).
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  if (USER_HTML_PATH.test(pathname)) {
    // Same policy the route sets, so whichever header wins the sandbox is kept.
    res.headers.set("Content-Security-Policy", `${USER_CONTENT_SANDBOX_CSP}; frame-ancestors 'self'`);
  } else if (pathname !== "/api/asset") {
    // /api/asset sets its own CSP per content type.
    res.headers.set("Content-Security-Policy", "frame-ancestors 'self'");
  }
  // Keep private app pages, API responses and non-production deploys (*.vercel.app previews)
  // out of search indexes. The OG image route stays indexable for link unfurls.
  if (
    (NOINDEX_PATH.test(pathname) && !pathname.startsWith("/api/og")) ||
    (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")
  ) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=63072000");
  }
  return res;
}

const PROTECTED_PATH = /^\/(sites|site|account|admin)(\/|$)/;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Server-to-server callers that never send a browser Origin (signature-verified instead). */
const CSRF_EXEMPT_PATHS = ["/api/billing/webhook", "/api/billing/webhook-thin"];

/**
 * CSRF guard for state-changing API calls on the app host. SameSite=Lax does not help here:
 * user sites on `*.tiny.garden` are *same-site* with the app. Browsers always send `Origin` on
 * cross-origin POST/PUT/PATCH/DELETE, so require it (when present) to match the app host.
 * Non-browser clients (CLI with a bearer token, curl) send neither header and are allowed.
 */
function isCrossOriginMutation(req: NextRequest, host: string): boolean {
  if (SAFE_METHODS.has(req.method)) return false;
  if (!req.nextUrl.pathname.startsWith("/api/")) return false;
  if (CSRF_EXEMPT_PATHS.includes(req.nextUrl.pathname)) return false;
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() !== host;
    } catch {
      return true;
    }
  }
  const fetchSite = req.headers.get("sec-fetch-site");
  return fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none";
}

export function middleware(req: NextRequest) {
  const hostname = requestHostname(req.headers);
  const siteDomain = configuredSiteDomain();

  if (process.env.NODE_ENV === "production" && req.nextUrl.pathname.startsWith("/dev")) {
    return new NextResponse(null, { status: 404 });
  }

  const pathname = req.nextUrl.pathname;
  const siteSub = wildcardSiteSubdomain(hostname, siteDomain);

  // Subdomain / *.localhost static sites: rewrite to the serve handler. The app API is NOT
  // reachable on site hosts (user-controlled script runs there) — only the asset proxy, which
  // generated pages reference.
  if (siteSub) {
    if (pathname.startsWith("/api/")) {
      if (pathname === "/api/asset") return NextResponse.next();
      return new NextResponse(null, { status: 404 });
    }
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-tiny-garden-site-path", pathname);
    return NextResponse.rewrite(
      new URL(`/api/serve/site/${siteSub}${pathname}`, req.url),
      { request: { headers: requestHeaders } }
    );
  }

  // Check if this is the main app domain
  const isAppDomain = isAppHostname(hostname, siteDomain);

  // One canonical app host: the session cookie is host-only, so www must not be a second app.
  if (hostname === `www.${siteDomain}`) {
    const url = req.nextUrl.clone();
    url.host = siteDomain;
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  // If not the app domain and not a subdomain, treat as custom domain
  if (!isAppDomain) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-tiny-garden-site-path", req.nextUrl.pathname);
    return NextResponse.rewrite(
      new URL(`/api/serve/domain/${hostname}${req.nextUrl.pathname}`, req.url),
      { request: { headers: requestHeaders } }
    );
  }

  const requestHost = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (isCrossOriginMutation(req, requestHost)) {
    return withAppSecurityHeaders(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 }),
      pathname
    );
  }

  // Generated sites are only served on their own hosts. On the app host this path would put
  // user HTML on the app origin (and share a CDN cache entry with the site host's response).
  if (pathname.startsWith("/api/serve/")) {
    return withAppSecurityHeaders(new NextResponse("Not found", { status: 404 }), pathname);
  }

  // Protect dashboard routes — require a decryptable session (not just cookie presence).
  // Whole path segments only — a bare prefix match would also catch /sitemap.xml.
  const isProtected = PROTECTED_PATH.test(pathname);

  // Only decrypt the session where it gates access (saves work on every other request).
  const rawSession = isProtected ? req.cookies.get(SESSION_COOKIE_NAME)?.value : undefined;
  const session = isProtected ? parseSessionCookie(rawSession) : null;

  if (isProtected && !session) {
    const login = NextResponse.redirect(new URL("/login", req.url));
    if (rawSession) {
      const base = sessionCookieBaseOptions();
      login.cookies.set(SESSION_COOKIE_NAME, "", {
        ...base,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 0,
      });
    }
    return withAppSecurityHeaders(login, pathname);
  }

  return withAppSecurityHeaders(NextResponse.next(), pathname);
}

export const config = {
  // Skip Next internals and static image/font files (no host routing or auth needed).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf)$).*)",
  ],
  runtime: "nodejs",
};
