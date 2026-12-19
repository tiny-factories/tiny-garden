import { isAppHostname, requestHostname } from "./hosts";

/**
 * Headers for responses whose body is user-controlled HTML (generated sites, template previews,
 * mirrored assets) when served from the main app origin.
 *
 * `Content-Security-Policy: sandbox` gives the document an opaque origin even when it's opened
 * directly (not just inside an iframe), so script in it can't read app cookies or call `/api/*`
 * as the signed-in user. Template JS keeps working: none of it relies on storage or same-origin
 * access to the parent.
 */
export const USER_CONTENT_SANDBOX_CSP =
  "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads";

export function userContentHtmlHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Content-Security-Policy": `${USER_CONTENT_SANDBOX_CSP}; frame-ancestors 'self'`,
    "X-Content-Type-Options": "nosniff",
    ...extra,
  };
}

/** `sandbox` attribute for iframes that show user-generated sites or previews (no allow-same-origin). */
export const USER_CONTENT_IFRAME_SANDBOX =
  "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals";

/**
 * Security headers for a generated-site response. On site/custom-domain hosts the page is its own
 * origin (and must stay frameable by the dashboard); on the app host it is sandboxed.
 */
export function servedSiteSecurityHeaders(requestHeaders: Headers): Record<string, string> {
  if (isAppHostname(requestHostname(requestHeaders))) {
    return userContentHtmlHeaders();
  }
  return { "X-Content-Type-Options": "nosniff" };
}
