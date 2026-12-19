import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { ArenaClient } from "../../src/lib/arena";
import {
  type AssetMap,
  arenaChannelToSiteDataChannel,
  assetExtension,
  buildStaticSite,
  channelBlocksForTemplate,
  collectMirrorableAssetUrls,
  hashAssetUrl,
  MAX_MIRROR_ASSET_BYTES,
} from "../../src/lib/build-core";
import {
  extractChannelStylesCss,
  resolveSiteCustomCss,
} from "../../src/lib/channel-styles";

/**
 * `tg export` — the self-hosted tier. Builds an Are.na channel into a
 * self-contained static site locally using a personal access token
 * (https://dev.are.na → "Personal Access Token"). No server, no database:
 * the same build core the hosted product uses, bundled into the CLI.
 */

interface ThemeColorFlags {
  bg?: string;
  text?: string;
  accent?: string;
  border?: string;
}

function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function getFlagString(
  flags: Record<string, string | boolean>,
  key: string
): string | null {
  const value = flags[key];
  return typeof value === "string" ? value : null;
}

/** Bundled templates ship next to dist/ in the npm package; a repo checkout falls back to the repo root. */
async function resolveTemplatesDir(explicit: string | null): Promise<string> {
  const candidates: string[] = [];
  if (explicit) candidates.push(path.resolve(explicit));
  if (process.env.TG_TEMPLATES_DIR) {
    candidates.push(path.resolve(process.env.TG_TEMPLATES_DIR));
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  candidates.push(path.join(here, "..", "templates"));
  candidates.push(path.join(here, "..", "..", "templates"));

  for (const dir of candidates) {
    try {
      const stat = await fs.stat(dir);
      if (stat.isDirectory()) return dir;
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    "Could not locate a templates directory. Pass --templates-dir <path> or set TG_TEMPLATES_DIR."
  );
}

function themeColorsJson(flags: Record<string, string | boolean>): string | null {
  const picks: ThemeColorFlags = {};
  for (const key of ["bg", "text", "accent", "border"] as const) {
    const value = getFlagString(flags, key);
    if (!value) continue;
    if (!isHexColor(value)) throw new Error(`Invalid --${key} color: ${value}`);
    picks[key] = value;
  }
  if (Object.keys(picks).length === 0) return null;
  return JSON.stringify({
    background: picks.bg || "#ffffff",
    text: picks.text || "#1a1a1a",
    accent: picks.accent || "#555555",
    border: picks.border || "#e5e5e5",
  });
}

function themeFontsJson(flags: Record<string, string | boolean>): string | null {
  const heading = getFlagString(flags, "heading");
  const body = getFlagString(flags, "body");
  if (!heading && !body) return null;
  return JSON.stringify({
    heading: heading || "system",
    body: body || "system",
  });
}

async function downloadAssetLocally(
  url: string,
  assetDir: string
): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;

    const lenHdr = res.headers.get("content-length");
    if (lenHdr) {
      const n = parseInt(lenHdr, 10);
      if (Number.isFinite(n) && n > MAX_MIRROR_ASSET_BYTES) {
        await res.body?.cancel?.();
        return null;
      }
    }

    const contentType = res.headers.get("content-type") || undefined;
    const filename = `${hashAssetUrl(url)}${assetExtension(url, contentType)}`;
    const buffer = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(path.join(assetDir, filename), buffer);
    return `assets/${filename}`;
  } catch {
    return null;
  }
}

/** Download mirrorable assets into out/assets/, mapping source URLs to relative paths. */
async function downloadAssets(
  urls: string[],
  outDir: string
): Promise<AssetMap> {
  const assetMap: AssetMap = new Map();
  if (urls.length === 0) return assetMap;

  const assetDir = path.join(outDir, "assets");
  await fs.mkdir(assetDir, { recursive: true });

  // Small batches keep peak memory bounded on large channels.
  for (let i = 0; i < urls.length; i += 5) {
    const batch = urls.slice(i, i + 5);
    const results = await Promise.all(
      batch.map((url) => downloadAssetLocally(url, assetDir))
    );
    batch.forEach((url, idx) => {
      if (results[idx]) assetMap.set(url, results[idx]!);
    });
    process.stdout.write(
      `\rDownloading assets… ${Math.min(i + 5, urls.length)}/${urls.length}`
    );
  }
  process.stdout.write("\n");
  return assetMap;
}

export async function cmdExport(
  flags: Record<string, string | boolean>
): Promise<void> {
  const channelSlug = getFlagString(flags, "channel");
  if (!channelSlug) {
    throw new Error(
      "Usage: tg export --channel <slug> [--template <slug>] [--out <dir>] [--token <token>]\n" +
        "       [--assets download|hotlink] [--bg <hex>] [--text <hex>] [--accent <hex>] [--border <hex>]\n" +
        "       [--heading <font>] [--body <font>] [--url <site-url>] [--no-attribution] [--templates-dir <path>]"
    );
  }

  const token = getFlagString(flags, "token") || process.env.ARENA_TOKEN;
  if (!token) {
    throw new Error(
      "No Are.na token. Pass --token <token> or set ARENA_TOKEN.\n" +
        "Create a personal access token at https://dev.are.na (no OAuth app needed)."
    );
  }

  const template = getFlagString(flags, "template") || "blog";
  const assetsMode = (getFlagString(flags, "assets") || "download").toLowerCase();
  if (assetsMode !== "download" && assetsMode !== "hotlink") {
    throw new Error(`Invalid --assets "${assetsMode}". Expected "download" or "hotlink".`);
  }

  const templatesDir = await resolveTemplatesDir(getFlagString(flags, "templates-dir"));
  const subdomain = channelSlug.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const outDir = path.resolve(getFlagString(flags, "out") || `./${subdomain || "site"}`);

  console.log(`Fetching channel "${channelSlug}" from Are.na…`);
  const client = new ArenaClient(token);
  const channel = await client.getChannel(channelSlug);
  const blocks = await client.getAllChannelBlocks(channelSlug);
  console.log(`Fetched ${blocks.length} blocks.`);

  const channelCss = extractChannelStylesCss(blocks);
  const sourceChannel = arenaChannelToSiteDataChannel(channel);
  const sourceBlocks = channelBlocksForTemplate(blocks);

  await fs.mkdir(outDir, { recursive: true });

  let assetMap: AssetMap = new Map();
  if (assetsMode === "download") {
    const { urls } = collectMirrorableAssetUrls(
      sourceBlocks,
      sourceChannel.user.avatar_url
    );
    assetMap = await downloadAssets(urls, outDir);
    const missed = urls.length - assetMap.size;
    if (missed > 0) {
      console.warn(
        `Warning: ${missed} asset(s) could not be downloaded and will stay linked to Are.na.`
      );
    }
  }

  const { files } = await buildStaticSite({
    channel: sourceChannel,
    blocks: sourceBlocks,
    template,
    templatesDir,
    subdomain: subdomain || "site",
    siteUrl: getFlagString(flags, "url") || "",
    customCss: resolveSiteCustomCss(null, channelCss),
    themeColors: themeColorsJson(flags),
    themeFonts: themeFontsJson(flags),
    attribution: { enabled: flags["no-attribution"] !== true },
    assetMap,
  });

  for (const [filename, html] of files) {
    await fs.writeFile(path.join(outDir, filename), html);
  }

  const pageCount = files.size;
  console.log(
    `Exported ${pageCount} page${pageCount === 1 ? "" : "s"}${
      assetMap.size > 0 ? ` and ${assetMap.size} assets` : ""
    } to ${outDir}`
  );
  console.log(
    "Serve it with any static host — e.g. `npx serve`, Netlify drop, or GitHub Pages."
  );
}
