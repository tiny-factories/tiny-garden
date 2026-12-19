// Source-provider registry. Are.na (default) is handled inline in build.ts; this
// registry covers the external, connected-account providers. Keeping Are.na out of
// the registry avoids a circular import back into build.ts. See docs/integrations.md.

import type { ConnectedAccount, Site } from "@prisma/client";
import { prisma } from "../db";
import { refreshDropboxToken } from "../dropbox";
import { refreshGoogleToken } from "../gdrive";
import { dropboxProvider } from "./dropbox";
import { gdriveProvider } from "./gdrive";
import type { BuildSource, ProviderId, SourceProvider } from "./types";

const REGISTRY: Partial<Record<ProviderId, SourceProvider>> = {
  dropbox: dropboxProvider,
  gdrive: gdriveProvider,
};

/** Provider for `id`, or null when it's Are.na (handled inline in build.ts). */
export function getSourceProvider(id: string): SourceProvider | null {
  return REGISTRY[id as ProviderId] ?? null;
}

/** True for connected-account providers (dropbox, gdrive); false for Are.na. */
export function isExternalProvider(id: string): boolean {
  return getSourceProvider(id) !== null;
}

export function listSourceProviders(): SourceProvider[] {
  return Object.values(REGISTRY).filter(Boolean) as SourceProvider[];
}

/** Refresh the access token if it's expired/near-expiry, persisting new tokens. */
export async function ensureFreshAccount(account: ConnectedAccount): Promise<ConnectedAccount> {
  const SKEW_MS = 60_000;
  const stillValid = account.expiresAt && account.expiresAt.getTime() - Date.now() > SKEW_MS;
  if (stillValid || !account.refreshToken) return account;

  let refreshed: { accessToken: string; refreshToken: string | null; expiresIn: number | null } | null = null;
  if (account.provider === "dropbox") {
    refreshed = await refreshDropboxToken(account.refreshToken);
  } else if (account.provider === "gdrive") {
    refreshed = await refreshGoogleToken(account.refreshToken);
  }
  if (!refreshed) return account;

  const expiresAt = refreshed.expiresIn
    ? new Date(Date.now() + refreshed.expiresIn * 1000)
    : null;
  return prisma.connectedAccount.update({
    where: { id: account.id },
    data: {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken ?? account.refreshToken,
      expiresAt,
    },
  });
}

/** Build-time entry point for non-Are.na sites. Loads + refreshes the account. */
export async function loadExternalBuildSource(site: Site): Promise<BuildSource> {
  const provider = getSourceProvider(site.provider);
  if (!provider) {
    throw new Error(`No external source provider registered for "${site.provider}"`);
  }
  if (!site.connectedAccountId) {
    throw new Error(`Site ${site.id} (${site.provider}) has no connected account`);
  }
  const raw = await prisma.connectedAccount.findUniqueOrThrow({
    where: { id: site.connectedAccountId },
  });
  const account = await ensureFreshAccount(raw);
  return provider.fetchBuildSource({ site, account });
}
