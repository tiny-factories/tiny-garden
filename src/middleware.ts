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

/** App-origin paths whose response body is user-generated HTML. */
const USER_HTML_PATH = /^\/api\/(serve\/|templates\/preview|sites\/[^/]+\/preview)/;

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
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=63072000");
  }
  return res;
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
      new URL(`/api/serve/${siteSub}${pathname}`, req.url),
      { request: { headers: requestHeaders } }
    );
  }

  // Check if this is the main app domain
  const isAppDomain = isAppHostname(hostname, siteDomain);

  // If not the app domain and not a subdomain, treat as custom domain
  if (!isAppDomain) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-tiny-garden-site-path", req.nextUrl.pathname);
    return NextResponse.rewrite(
      new URL(`/api/serve/_custom/${hostname}${req.nextUrl.pathname}`, req.url),
      { request: { headers: requestHeaders } }
    );
  }

  // Protect dashboard routes — require a decryptable session (not just cookie presence).
  const isProtected =
    req.nextUrl.pathname.startsWith("/sites") ||
    req.nextUrl.pathname.startsWith("/site") ||
    req.nextUrl.pathname.startsWith("/account") ||
    req.nextUrl.pathname.startsWith("/admin");

  const rawSession = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = parseSessionCookie(rawSession);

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
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
  runtime: "nodejs",
};
