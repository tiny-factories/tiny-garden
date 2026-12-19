/**
 * Host classification shared by src/proxy.ts and route handlers.
 *
 * - App host: tiny.garden, www.tiny.garden, localhost, Vercel deployment hosts. Holds the session
 *   cookie and the real app + API. User-generated HTML must never run here unsandboxed.
 * - Site host: `<sub>.tiny.garden` / `<sub>.localhost` — generated static sites.
 * - Anything else is treated as a custom domain.
 */

export function configuredSiteDomain(): string {
  return (process.env.NEXT_PUBLIC_SITE_DOMAIN || "tiny.garden")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0];
}

/** Lower-cased hostname (no port) from x-forwarded-host / host. */
export function requestHostname(headers: Headers): string {
  const rawHost = (headers.get("x-forwarded-host") || headers.get("host") || "").toLowerCase();
  const host = rawHost.split(",")[0].trim();
  return host.split(":")[0] || host;
}

/**
 * Wildcard hosts that serve generated static sites (e.g. channel.tiny.garden, channel.localhost).
 * `*.localhost` is supported in modern browsers for local multi-tenant testing without /etc/hosts.
 */
export function wildcardSiteSubdomain(hostname: string, siteDomain = configuredSiteDomain()): string | null {
  if (
    hostname.endsWith(`.${siteDomain}`) &&
    hostname !== siteDomain &&
    hostname !== `www.${siteDomain}`
  ) {
    const sub = hostname.slice(0, -(`.${siteDomain}`).length);
    return sub || null;
  }
  if (hostname.endsWith(".localhost") && hostname !== "localhost") {
    const sub = hostname.replace(/\.localhost$/i, "");
    if (sub && sub.toLowerCase() !== "www") return sub;
  }
  return null;
}

export function isAppHostname(hostname: string, siteDomain = configuredSiteDomain()): boolean {
  const vercelUrl = (process.env.VERCEL_URL || "").toLowerCase().split(":")[0];
  const isVercelDeploymentHost =
    hostname.endsWith(".vercel.app") || (vercelUrl ? hostname === vercelUrl : false);
  return (
    hostname === siteDomain ||
    hostname === `www.${siteDomain}` ||
    hostname.startsWith("localhost") ||
    hostname.startsWith("127.0.0.1") ||
    isVercelDeploymentHost
  );
}
