// Source-provider seam. Are.na is one implementation among several; each provider
// knows how to turn one "container" (channel / folder / collection) into the
// source half of a build (`channel` header + normalized `blocks`).
// See docs/integrations.md for the design and per-provider constraints.

import type { ConnectedAccount, Site } from "@prisma/client";
import type { SiteData, TemplateBlock } from "../build-core";

export type ProviderId = "arena" | "dropbox" | "gdrive";

/**
 * The source half of a build — everything a provider must produce so the rest of
 * `runBuild` (theming, blob mirroring, template render, serving) can proceed
 * unchanged. Mirrors the `channel` + `blocks` portions of {@link SiteData}.
 */
export interface BuildSource {
  channel: SiteData["channel"];
  blocks: TemplateBlock[];
  /**
   * Channel-embedded `styles.css` (an Are.na-specific feature). Non-Are.na
   * providers return `null`; site-level custom CSS still applies downstream.
   */
  channelCss: string | null;
}

/** What a provider needs at build time. `account` is null for Are.na (primary auth). */
export interface BuildContext {
  site: Site;
  /** Fresh (refreshed if needed) connected account for non-Are.na providers. */
  account: ConnectedAccount | null;
}

/** A pickable container in a provider: an Are.na channel, a Drive/Dropbox folder. */
export interface ProviderContainer {
  ref: string; // channel slug | folder id | folder path
  title: string;
  itemCount?: number;
  updatedAt?: string;
}

export interface SourceProvider {
  id: ProviderId;
  label: string;
  /** Whether this provider requires a linked ConnectedAccount (false for Are.na). */
  requiresConnectedAccount: boolean;

  /** Build-time: produce the source content for a site. */
  fetchBuildSource(ctx: BuildContext): Promise<BuildSource>;

  /**
   * List the containers the connected account can build from (for the new-site
   * picker). Optional while scaffolding; Are.na uses its own channel search UI.
   */
  listContainers?(account: ConnectedAccount | null): Promise<ProviderContainer[]>;

  /**
   * Opaque token that changes when the container changes (cursor / etag /
   * updated_at), used by the rebuild cron to skip unchanged sites.
   */
  changeToken?(ctx: BuildContext): Promise<string | null>;
}
