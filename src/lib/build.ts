import fs from "fs/promises";
import path from "path";
import { list, put } from "@vercel/blob";
import { writeBuildManifest } from "@/lib/blob-usage";
import { ArenaClient, type ArenaChannel } from "./arena";
import {
  type AssetMap,
  type SiteData,
  type TemplateBlock,
  arenaChannelToSiteDataChannel,
  assetExtension,
  buildStaticSite,
  channelBlocksForTemplate,
  collectMirrorableAssetUrls,
  contentTypeForSiteFile,
  hashAssetUrl,
  MAX_MIRROR_ASSET_BYTES,
} from "./build-core";
import {
  extractChannelStylesCss,
  resolveSiteCustomCss,
} from "./channel-styles";
import {
  arenaStatusFromError,
  BUILD_ERROR_LOCAL_ONLY,
  buildErrorCodeForArenaStatus,
  formatPersistedBuildError,
  isLocalDatabaseUrl,
} from "./build-errors";
import { prisma } from "./db";
import { isKnownTemplateSlug } from "./templates-manifest";
import { isExternalProvider, loadExternalBuildSource } from "./providers";
import { purgeSiteCache } from "./site-cache";

// Hosted build wrapper: Prisma site rows, provider dispatch, and Vercel Blob
// (or generated/ filesystem) persistence around the pure core in build-core.ts.

export {
  type SiteData,
  type TemplateBlock,
  arenaChannelToSiteDataChannel,
  channelBlocksForTemplate,
  finderOpenUrl,
  finderThumbContain,
  finderThumbUrl,
} from "./build-core";

function truncateForLog(url: string, max = 100): string {
  const u = url.replace(/\s+/g, "");
  if (u.length <= max) return u;
  return `${u.slice(0, max)}…`;
}

async function downloadAndUploadAsset(
  originalUrl: string,
  blobPath: string,
  blobToken: string,
  logSite?: string
): Promise<string | null> {
  const log = (msg: string, extra?: Record<string, string | number>) => {
    if (!logSite) return;
    const tail = extra
      ? ` ${Object.entries(extra)
          .map(([k, v]) => `${k}=${v}`)
          .join(" ")}`
      : "";
    console.info(`[build/assets] site=${logSite} ${msg}${tail}`);
  };

  try {
    const res = await fetch(originalUrl);
    if (!res.ok) {
      log("action=http_skip", {
        reason: "non_ok_status",
        status: res.status,
        url: truncateForLog(originalUrl),
      });
      return null;
    }

    const lenHdr = res.headers.get("content-length");
    if (lenHdr) {
      const n = parseInt(lenHdr, 10);
      if (Number.isFinite(n) && n > MAX_MIRROR_ASSET_BYTES) {
        await res.body?.cancel?.();
        log("action=http_skip", {
          reason: "content_length_over_cap",
          content_length_bytes: n,
          cap_bytes: MAX_MIRROR_ASSET_BYTES,
          url: truncateForLog(originalUrl),
        });
        return null;
      }
    }

    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const buffer = Buffer.from(await res.arrayBuffer());

    const ext = assetExtension(originalUrl, contentType);
    const hash = hashAssetUrl(originalUrl);
    const assetPath = `${blobPath}/${hash}${ext}`;

    const blob = await put(assetPath, buffer, {
      access: "private",
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      token: blobToken,
    });

    return blob.url;
  } catch (error) {
    if (logSite) {
      console.error(
        `[build/assets] site=${logSite} action=download_error url=${truncateForLog(originalUrl)}`,
        error
      );
    } else {
      console.error(`Failed to download asset: ${originalUrl}`, error);
    }
    return null;
  }
}

/**
 * Assets already mirrored for this site, keyed by URL hash (the blob filename stem).
 * Lets rebuilds skip re-downloading/re-uploading unchanged images.
 */
async function listMirroredAssets(blobPath: string, blobToken: string): Promise<Map<string, string>> {
  const byHash = new Map<string, string>();
  let cursor: string | undefined;
  try {
    do {
      const page = await list({ prefix: `${blobPath}/`, cursor, limit: 1000, token: blobToken });
      for (const b of page.blobs) {
        const file = b.pathname.slice(b.pathname.lastIndexOf("/") + 1);
        const stem = file.includes(".") ? file.slice(0, file.lastIndexOf(".")) : file;
        byHash.set(stem, b.url);
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch (err) {
    // Listing is an optimisation only — fall back to mirroring everything.
    console.warn(`[build/assets] list failed prefix=${blobPath}`, err);
  }
  return byHash;
}

/**
 * Mirror block/avatar assets to Blob. Map values are the final proxied URLs
 * (via /api/asset so links never expire), ready for the core's URL rewriting.
 */
async function processAssets(
  blocks: TemplateBlock[],
  avatarUrl: string,
  blobPath: string,
  blobToken: string,
  appUrl: string,
  logSite?: string
): Promise<AssetMap> {
  const assetMap: AssetMap = new Map();
  const { urls: deduped, attachmentSkipReasons } = collectMirrorableAssetUrls(
    blocks,
    avatarUrl
  );
  const proxied = (blobUrl: string) => `${appUrl}/api/asset?url=${encodeURIComponent(blobUrl)}`;

  // Reuse anything mirrored by a previous build.
  const mirrored = await listMirroredAssets(blobPath, blobToken);
  const unique: string[] = [];
  for (const url of deduped) {
    const existing = mirrored.get(hashAssetUrl(url));
    if (existing) assetMap.set(url, proxied(existing));
    else unique.push(url);
  }

  // Download and upload in small batches to cap peak memory (serverless ~1GB).
  for (let i = 0; i < unique.length; i += 5) {
    const batch = unique.slice(i, i + 5);
    const results = await Promise.all(
      batch.map((url) => downloadAndUploadAsset(url, blobPath, blobToken, logSite))
    );
    batch.forEach((url, idx) => {
      if (results[idx]) {
        assetMap.set(url, proxied(results[idx]!));
      }
    });
  }

  if (logSite && (Object.keys(attachmentSkipReasons).length > 0 || deduped.length > 0)) {
    console.info(
      `[build/assets] site=${logSite} phase=summary source_urls=${deduped.length} reused=${deduped.length - unique.length} mirrored_to_blob=${assetMap.size} attachment_mirror_skips=${JSON.stringify(attachmentSkipReasons)}`
    );
  }

  return assetMap;
}

export interface BuildSiteOptions {
  /** Channel already fetched by the caller (cron checks staleness first) — skips a refetch. */
  prefetchedChannel?: ArenaChannel;
  /** Cap on Are.na 429 back-off for batch callers. */
  maxRateLimitWaitMs?: number;
}

const UPLOAD_CONCURRENCY = 8;

export async function buildSite(siteId: string, opts: BuildSiteOptions = {}): Promise<string> {
  try {
    return await runBuild(siteId, opts);
  } catch (error) {
    const status = arenaStatusFromError(error);
    const code = buildErrorCodeForArenaStatus(status);
    const persisted = formatPersistedBuildError(code, error);
    await prisma.site
      .update({
        where: { id: siteId },
        data: { lastBuildError: persisted },
      })
      .catch(() => {});
    throw error;
  }
}

async function runBuild(siteId: string, opts: BuildSiteOptions = {}): Promise<string> {
  const site = await prisma.site.findUniqueOrThrow({
    where: { id: siteId },
    include: { user: true },
  });

  // Source dispatch: Are.na (default) inline; other providers via the registry.
  // See docs/integrations.md and src/lib/providers/.
  let sourceChannel: SiteData["channel"];
  let sourceBlocks: TemplateBlock[];
  let channelCss: string | null;
  if (isExternalProvider(site.provider)) {
    const source = await loadExternalBuildSource(site);
    sourceChannel = source.channel;
    sourceBlocks = source.blocks;
    channelCss = source.channelCss;
  } else {
    const client = new ArenaClient(site.user.arenaToken, {
      maxRateLimitWaitMs: opts.maxRateLimitWaitMs,
    });
    const channel = opts.prefetchedChannel ?? (await client.getChannel(site.channelSlug));
    const blocks = await client.getAllChannelBlocks(site.channelSlug);
    channelCss = extractChannelStylesCss(blocks);
    sourceChannel = arenaChannelToSiteDataChannel(channel);
    sourceBlocks = channelBlocksForTemplate(blocks);
  }
  const effectiveCustomCss = resolveSiteCustomCss(site.customCss, channelCss ?? "");

  const siteDomain = process.env.NEXT_PUBLIC_SITE_DOMAIN || "localhost:3000";
  const protocol = process.env.NODE_ENV === "production" ? "https" : "http";

  if (!(await isKnownTemplateSlug(site.template))) {
    throw new Error(`Unknown template "${site.template}".`);
  }

  const blobSitePrefix = `users/${site.user.arenaUsername}/sites/${site.subdomain}`;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://tiny.garden";
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;

  // With Blob: mirror assets first so generated pages reference proxied copies.
  let assetMap: AssetMap = new Map();
  if (blobToken) {
    assetMap = await processAssets(
      sourceBlocks,
      sourceChannel.user.avatar_url,
      `${blobSitePrefix}/assets`,
      blobToken,
      appUrl,
      site.subdomain
    );
  }

  const { files } = await buildStaticSite({
    channel: sourceChannel,
    blocks: sourceBlocks,
    template: site.template,
    subdomain: site.subdomain,
    siteUrl: `${protocol}://${site.subdomain}.${siteDomain}`,
    customCss: effectiveCustomCss,
    themeColors: site.themeColors,
    themeFonts: site.themeFonts,
    iconSeed: site.iconSeed,
    assetMap,
    lang: site.lang,
    appUrl,
  });

  if (blobToken) {
    // Upload child pages/feeds in small concurrent batches; index.html last so a
    // half-finished build never points visitors at pages that aren't there yet.
    const entries = [...files].filter(([filename]) => filename !== "index.html");
    for (let i = 0; i < entries.length; i += UPLOAD_CONCURRENCY) {
      await Promise.all(
        entries.slice(i, i + UPLOAD_CONCURRENCY).map(([filename, body]) =>
          put(`${blobSitePrefix}/${filename}`, body, {
            access: "private",
            contentType: contentTypeForSiteFile(filename),
            addRandomSuffix: false,
            allowOverwrite: true,
            token: blobToken,
          })
        )
      );
    }
    const indexBlob = await put(`${blobSitePrefix}/index.html`, files.get("index.html") ?? "", {
      access: "private",
      contentType: "text/html",
      addRandomSuffix: false,
      allowOverwrite: true,
      token: blobToken,
    });
    const indexBlobUrl = indexBlob.url;
    // What this build published, so the admin storage check can spot files nothing uses.
    await writeBuildManifest(blobSitePrefix, files.keys(), assetMap.values(), blobToken);

    await prisma.site.update({
      where: { id: siteId },
      data: {
        lastBuiltAt: new Date(),
        published: true,
        blobUrl: indexBlobUrl,
        lastBuildError: null,
      },
    });
    // New HTML is in Blob — drop the CDN's cached copy.
    await purgeSiteCache(site.subdomain);

    return indexBlobUrl;
  } else {
    // Use /tmp on Vercel (read-only fs), or generated/ locally
    const base = process.env.VERCEL ? "/tmp" : path.join(process.cwd(), "generated");
    const outputDir = path.join(base, site.subdomain);
    await fs.mkdir(outputDir, { recursive: true });
    for (const [filename, html] of files) {
      await fs.writeFile(path.join(outputDir, filename), html);
    }

    // A dev machine pointed at a shared database (e.g. production): the files above never
    // reach the live site, so don't record this as a successful, published build.
    if (!process.env.VERCEL && !isLocalDatabaseUrl(process.env.DATABASE_URL)) {
      console.warn(
        `[build] ${site.subdomain}: built locally to ${outputDir} without BLOB_READ_WRITE_TOKEN; ` +
          "the live site was NOT updated. Rebuild on tiny.garden to publish."
      );
      await prisma.site.update({
        where: { id: siteId },
        data: {
          lastBuildError: `${BUILD_ERROR_LOCAL_ONLY}|Built on a development machine without Blob storage; files are only in generated/${site.subdomain}`,
        },
      });
      return outputDir;
    }

    await prisma.site.update({
      where: { id: siteId },
      data: {
        lastBuiltAt: new Date(),
        published: true,
        lastBuildError: null,
      },
    });

    return outputDir;
  }
}
