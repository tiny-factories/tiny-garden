import { get, list, put } from "@vercel/blob";
import { revalidateTag, unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";

/**
 * Vercel Blob storage for the admin Usage page: how much each site stores, and which
 * files nothing uses any more.
 *
 * Every build writes a manifest of the files it published (pages plus the mirrored images
 * they point at) to `<site prefix>/_meta/manifest.json`. The site server only serves
 * top-level filenames, so the manifest is never public, and deleting a site's prefix
 * deletes it too.
 */

export const MANIFEST_FILE = "_meta/manifest.json";
const SITE_PATH = /^users\/([^/]+)\/sites\/([^/]+)\/(.+)$/;
/** Pages are rewritten on every build; anything this much older than index.html is stale. */
const STALE_PAGE_MARGIN_MS = 60 * 60 * 1000;

export type BuildManifest = { version: 1; builtAt: string; files: string[] };

/** Blob pathname inside an /api/asset?url=… proxied URL (what the asset map holds). */
export function blobPathnameFromAssetUrl(proxied: string): string | null {
  try {
    const inner = new URL(proxied).searchParams.get("url");
    if (!inner) return null;
    return decodeURIComponent(new URL(inner).pathname.replace(/^\//, ""));
  } catch {
    return null;
  }
}

/** Record what this build published. Best effort: a failed write only hides the unused-file check. */
export async function writeBuildManifest(
  sitePrefix: string,
  filenames: Iterable<string>,
  assetUrls: Iterable<string>,
  token: string
): Promise<void> {
  const files = new Set<string>();
  for (const f of filenames) files.add(`${sitePrefix}/${f}`);
  for (const url of assetUrls) {
    const p = blobPathnameFromAssetUrl(url);
    if (p) files.add(p);
  }
  const manifest: BuildManifest = { version: 1, builtAt: new Date().toISOString(), files: [...files].sort() };
  try {
    await put(`${sitePrefix}/${MANIFEST_FILE}`, JSON.stringify(manifest), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
      token,
    });
  } catch (err) {
    console.warn(`[build] manifest write failed prefix=${sitePrefix}`, err);
  }
}

export type BlobFile = { pathname: string; size: number; uploadedAt: number };
export type KnownSite = {
  id: string;
  subdomain: string;
  arenaUsername: string;
  /**
   * Folder the live index.html is served from (from Site.blobUrl). Usually the expected
   * users/<name>/sites/<subdomain>, but a site built before an Are.na username change, or
   * under the older sites/<subdomain>/ layout, is still served from its old folder.
   */
  liveFolder: string | null;
};

/** Folder a live site is served from, from its index.html blob URL. */
export function liveFolderFromBlobUrl(blobUrl: string | null): string | null {
  if (!blobUrl) return null;
  try {
    const path = decodeURIComponent(new URL(blobUrl).pathname.replace(/^\//, ""));
    const slash = path.lastIndexOf("/");
    return slash > 0 ? path.slice(0, slash) : null;
  } catch {
    return null;
  }
}

const expectedFolder = (s: Pick<KnownSite, "arenaUsername" | "subdomain">) =>
  `users/${s.arenaUsername}/sites/${s.subdomain}`;

/** The site folder a file sits in: current layout, the older sites/<subdomain>/ one, or none. */
function folderOf(pathname: string): { folder: string; legacy: boolean } | null {
  const m = SITE_PATH.exec(pathname);
  if (m) return { folder: `users/${m[1]}/sites/${m[2]}`, legacy: false };
  const legacy = /^sites\/([^/]+)\//.exec(pathname);
  if (legacy) return { folder: `sites/${legacy[1]}`, legacy: true };
  return null;
}

type Bucket = { bytes: number; files: number };
const bucket = (): Bucket => ({ bytes: 0, files: 0 });
const add = (b: Bucket, size: number) => {
  b.bytes += size;
  b.files += 1;
};

export type BlobSiteUsage = {
  siteId: string;
  subdomain: string;
  bytes: number;
  files: number;
  unusedBytes: number;
  unusedFiles: number;
  /** false when the site hasn't been rebuilt since manifests began: its unused images are unknown. */
  checked: boolean;
};

export type BlobUsage = {
  totalBytes: number;
  totalFiles: number;
  sites: BlobSiteUsage[];
  siteCount: number;
  leftovers: {
    /** Site folders no site uses: deleted sites, or old copies after a subdomain or username change. */
    deletedSites: Bucket & { folders: number };
    /** Pages and images a site's latest build no longer uses. */
    unused: Bucket & { sites: number };
    /** Files outside any site folder, and old-layout folders no site is served from. */
    other: Bucket;
  };
  /** Sites whose images can't be checked until their next build writes a manifest. */
  unchecked: { sites: number; bytes: number };
  /**
   * Files still stored, grouped by the month they were uploaded ("YYYY-MM", oldest first).
   * A lower bound on past storage: deleted files are gone from the listing.
   */
  byUploadMonth: { month: string; bytes: number; files: number }[];
  scannedAt: string;
};

/**
 * Pure: totals, per-site usage and leftovers from a full Blob listing. A folder counts as in
 * use when it is a site's expected folder or the one its live index.html is served from.
 */
export function summarizeBlobUsage(
  blobs: BlobFile[],
  sites: KnownSite[],
  manifests: Map<string, BuildManifest>,
  now = new Date()
): BlobUsage {
  const siteByFolder = new Map<string, KnownSite>();
  for (const s of sites) {
    siteByFolder.set(expectedFolder(s), s);
    if (s.liveFolder) siteByFolder.set(s.liveFolder, s);
  }
  const folders = new Map<string, BlobFile[]>();
  const deletedFolders = new Set<string>();
  const leftovers = {
    deletedSites: { ...bucket(), folders: 0 },
    unused: { ...bucket(), sites: 0 },
    other: bucket(),
  };
  let totalBytes = 0;
  const uploads = new Map<string, Bucket>();

  for (const b of blobs) {
    totalBytes += b.size;
    const month = new Date(b.uploadedAt).toISOString().slice(0, 7);
    if (!uploads.has(month)) uploads.set(month, bucket());
    add(uploads.get(month)!, b.size);
    const where = folderOf(b.pathname);
    if (where && siteByFolder.has(where.folder)) {
      const list = folders.get(where.folder) ?? [];
      list.push(b);
      folders.set(where.folder, list);
    } else if (where && !where.legacy) {
      add(leftovers.deletedSites, b.size);
      deletedFolders.add(where.folder);
    } else {
      add(leftovers.other, b.size);
    }
  }
  leftovers.deletedSites.folders = deletedFolders.size;

  const bySite = new Map<string, BlobSiteUsage>();
  for (const [folder, files] of folders) {
    const site = siteByFolder.get(folder)!;
    let usage = bySite.get(site.id);
    if (!usage) {
      const expected = expectedFolder(site);
      usage = {
        siteId: site.id,
        subdomain: site.subdomain,
        bytes: 0,
        files: 0,
        unusedBytes: 0,
        unusedFiles: 0,
        checked: manifests.has(expected) && (!site.liveFolder || site.liveFolder === expected),
      };
      bySite.set(site.id, usage);
    }
    const manifest = manifests.get(folder);
    const inManifest = manifest ? new Set(manifest.files) : null;
    const builtAt = manifest ? Date.parse(manifest.builtAt) : NaN;
    const index = files.find((f) => f.pathname === `${folder}/index.html`);
    for (const f of files) {
      usage.bytes += f.size;
      usage.files += 1;
      const rel = f.pathname.slice(folder.length + 1);
      if (rel === MANIFEST_FILE) continue;
      let unused = false;
      if (inManifest) {
        // Uploaded before the latest build finished, and that build didn't publish it.
        unused = !inManifest.has(f.pathname) && f.uploadedAt < builtAt;
      } else if (!rel.startsWith("assets/") && !rel.startsWith("_meta/") && index) {
        // No manifest yet: pages are still checkable, since every build rewrites all of them.
        unused = f.uploadedAt < index.uploadedAt - STALE_PAGE_MARGIN_MS;
      }
      if (unused) {
        usage.unusedBytes += f.size;
        usage.unusedFiles += 1;
      }
    }
  }

  const unchecked = { sites: 0, bytes: 0 };
  for (const usage of bySite.values()) {
    if (usage.unusedFiles > 0) {
      leftovers.unused.bytes += usage.unusedBytes;
      leftovers.unused.files += usage.unusedFiles;
      leftovers.unused.sites += 1;
    }
    if (!usage.checked) {
      unchecked.sites += 1;
      unchecked.bytes += usage.bytes;
    }
  }

  const perSite = [...bySite.values()].sort((a, b) => b.bytes - a.bytes);
  return {
    totalBytes,
    totalFiles: blobs.length,
    sites: perSite.slice(0, 15),
    siteCount: perSite.length,
    leftovers,
    unchecked,
    byUploadMonth: [...uploads.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, b]) => ({ month, bytes: b.bytes, files: b.files })),
    scannedAt: now.toISOString(),
  };
}

async function listAllBlobs(token: string): Promise<BlobFile[]> {
  const out: BlobFile[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ cursor, limit: 1000, token });
    for (const b of page.blobs) {
      out.push({ pathname: b.pathname, size: b.size, uploadedAt: new Date(b.uploadedAt).getTime() });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function readManifest(pathname: string, token: string): Promise<BuildManifest | null> {
  try {
    const res = await get(pathname, { access: "private", token, useCache: false });
    if (!res || res.statusCode !== 200) return null;
    const parsed = JSON.parse(await new Response(res.stream).text()) as BuildManifest;
    return parsed?.version === 1 && Array.isArray(parsed.files) ? parsed : null;
  } catch {
    return null;
  }
}

const BLOB_USAGE_TAG = "admin-blob-usage";

export async function scanBlobStorageNow(): Promise<BlobUsage> {
  const token = process.env.BLOB_READ_WRITE_TOKEN!;
  const [blobs, rows] = await Promise.all([
    listAllBlobs(token),
    prisma.site.findMany({
      select: { id: true, subdomain: true, blobUrl: true, user: { select: { arenaUsername: true } } },
    }),
  ]);
  const sites: KnownSite[] = rows.map((r) => ({
    id: r.id,
    subdomain: r.subdomain,
    arenaUsername: r.user.arenaUsername,
    liveFolder: liveFolderFromBlobUrl(r.blobUrl),
  }));
  const known = new Set(sites.map(expectedFolder));

  const manifestPaths = blobs
    .map((b) => b.pathname)
    .filter((p) => p.endsWith(`/${MANIFEST_FILE}`) && known.has(p.slice(0, -(MANIFEST_FILE.length + 1))));
  const manifests = new Map<string, BuildManifest>();
  for (let i = 0; i < manifestPaths.length; i += 8) {
    const batch = manifestPaths.slice(i, i + 8);
    const read = await Promise.all(batch.map((p) => readManifest(p, token)));
    batch.forEach((p, j) => {
      if (read[j]) manifests.set(p.slice(0, -(MANIFEST_FILE.length + 1)), read[j]!);
    });
  }
  return summarizeBlobUsage(blobs, sites, manifests);
}

const scanBlobStorage = unstable_cache(scanBlobStorageNow, [BLOB_USAGE_TAG], {
  revalidate: 6 * 60 * 60,
  tags: [BLOB_USAGE_TAG],
});

export type BlobUsageResult = { configured: false } | ({ configured: true } & BlobUsage);

/** Cached for 6 hours: a full scan lists every file, and Vercel bills each list call. */
export async function getBlobUsage({ refresh = false } = {}): Promise<BlobUsageResult> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { configured: false };
  if (refresh) {
    // Scan now, and drop the cached copy so the next page load picks up the fresh result.
    revalidateTag(BLOB_USAGE_TAG);
    return { configured: true, ...(await scanBlobStorageNow()) };
  }
  return { configured: true, ...(await scanBlobStorage()) };
}
