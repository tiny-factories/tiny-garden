/**
 * Session cookie scope.
 *
 * The cookie is always host-only (no `Domain`): user-generated sites live on `*.tiny.garden`, so a
 * parent-domain cookie would be sent to — and could be overwritten by — every user site.
 * In production the `__Host-` prefix makes the browser enforce that (Secure, Path=/, no Domain),
 * which also blocks cookie tossing from sibling subdomains. Local http dev can't use the prefix
 * (it requires Secure), so it keeps the plain name.
 */
export function sessionCookieBaseOptions(): { path: string } {
  return { path: "/" };
}
