import fs from "fs/promises";
import path from "path";
import { put } from "@vercel/blob";
import { ArenaClient } from "./arena";
import {
  type AssetMap,
  type SiteData,
  type TemplateBlock,
  arenaChannelToSiteDataChannel,
  assetExtension,
  buildStaticSite,
  channelBlocksForTemplate,
  collectMirrorableAssetUrls,
  hashAssetUrl,
  MAX_MIRROR_ASSET_BYTES,
} from "./build-core";
import {
  extractChannelStylesCss,
  resolveSiteCustomCss,
} from "./channel-styles";
import {
  arenaStatusFromError,
  buildErrorCodeForArenaStatus,
  formatPersistedBuildError,
} from "./build-errors";
import { prisma } from "./db";
import { isKnownTemplateSlug } from "./templates-manifest";
import { isExternalProvider, loadExternalBuildSource } from "./providers";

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
  const { urls: unique, attachmentSkipReasons } = collectMirrorableAssetUrls(
    blocks,
    avatarUrl
  );

  // Download and upload in small batches to cap peak memory (serverless ~1GB).
  for (let i = 0; i < unique.length; i += 5) {
    const batch = unique.slice(i, i + 5);
    const results = await Promise.all(
      batch.map((url) => downloadAndUploadAsset(url, blobPath, blobToken, logSite))
    );
    batch.forEach((url, idx) => {
      if (results[idx]) {
        assetMap.set(url, `${appUrl}/api/asset?url=${encodeURIComponent(results[idx]!)}`);
      }
    });
  }

  if (logSite && (Object.keys(attachmentSkipReasons).length > 0 || unique.length > 0)) {
    console.info(
      `[build/assets] site=${logSite} phase=summary source_urls=${unique.length} mirrored_to_blob=${assetMap.size} attachment_mirror_skips=${JSON.stringify(attachmentSkipReasons)}`
    );
  }

  return assetMap;
}

export async function buildSite(siteId: string): Promise<string> {
  try {
    return await runBuild(siteId);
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

async function runBuild(siteId: string): Promise<string> {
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
    const client = new ArenaClient(site.user.arenaToken);
    const channel = await client.getChannel(site.channelSlug);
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
  });

  if (blobToken) {
    let indexBlobUrl = "";
    for (const [filename, html] of files) {
      const blob = await put(`${blobSitePrefix}/${filename}`, html, {
        access: "private",
        contentType: "text/html",
        addRandomSuffix: false,
        allowOverwrite: true,
        token: blobToken,
      });
      if (filename === "index.html") indexBlobUrl = blob.url;
    }

    await prisma.site.update({
      where: { id: siteId },
      data: {
        lastBuiltAt: new Date(),
        published: true,
        blobUrl: indexBlobUrl,
        lastBuildError: null,
      },
    });

    return indexBlobUrl;
  } else {
    // Use /tmp on Vercel (read-only fs), or generated/ locally
    const base = process.env.VERCEL ? "/tmp" : path.join(process.cwd(), "generated");
    const outputDir = path.join(base, site.subdomain);
    await fs.mkdir(outputDir, { recursive: true });
    for (const [filename, html] of files) {
      await fs.writeFile(path.join(outputDir, filename), html);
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
