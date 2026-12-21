import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import {
  blobPathnameFromAssetUrl,
  liveFolderFromBlobUrl,
  summarizeBlobUsage,
  type BlobFile,
  type BuildManifest,
} from "./blob-usage";

const HOUR = 60 * 60 * 1000;
const T = Date.parse("2026-12-21T12:00:00Z");
const file = (pathname: string, size: number, uploadedAt = T): BlobFile => ({ pathname, size, uploadedAt });
const sites = [
  { id: "s1", subdomain: "garden", arenaUsername: "ann", liveFolder: "users/ann/sites/garden" },
  { id: "s2", subdomain: "notes", arenaUsername: "bob", liveFolder: null },
];

describe("blobPathnameFromAssetUrl", () => {
  it("pulls the blob pathname out of a proxied /api/asset URL", () => {
    const blob = "https://abc.private.blob.vercel-storage.com/users/ann/sites/garden/assets/0123abcd.jpg";
    expect(
      blobPathnameFromAssetUrl(`https://tiny.garden/api/asset?url=${encodeURIComponent(blob)}`)
    ).toBe("users/ann/sites/garden/assets/0123abcd.jpg");
  });

  it("returns null for anything else", () => {
    expect(blobPathnameFromAssetUrl("https://tiny.garden/api/asset")).toBeNull();
    expect(blobPathnameFromAssetUrl("not a url")).toBeNull();
  });
});

describe("summarizeBlobUsage", () => {
  it("counts files for deleted sites and files outside site folders as leftovers", () => {
    const r = summarizeBlobUsage(
      [
        file("users/ann/sites/garden/index.html", 100),
        file("users/old/sites/gone/index.html", 50),
        file("users/old/sites/gone/assets/a.jpg", 500),
        file("stray.txt", 7),
      ],
      sites,
      new Map()
    );
    expect(r.totalBytes).toBe(657);
    expect(r.totalFiles).toBe(4);
    expect(r.leftovers.deletedSites).toEqual({ bytes: 550, files: 2, folders: 1 });
    expect(r.leftovers.other).toEqual({ bytes: 7, files: 1 });
    expect(r.siteCount).toBe(1);
    expect(r.sites[0]).toMatchObject({ siteId: "s1", subdomain: "garden", bytes: 100, checked: false });
  });

  it("uses the build manifest to find images and pages the latest build dropped", () => {
    const builtAt = new Date(T).toISOString();
    const manifest: BuildManifest = {
      version: 1,
      builtAt,
      files: ["users/ann/sites/garden/index.html", "users/ann/sites/garden/assets/keep.jpg"],
    };
    const r = summarizeBlobUsage(
      [
        file("users/ann/sites/garden/index.html", 100, T - 1000),
        file("users/ann/sites/garden/assets/keep.jpg", 300, T - 10 * HOUR),
        file("users/ann/sites/garden/assets/old.jpg", 400, T - 10 * HOUR),
        file("users/ann/sites/garden/block-9.html", 20, T - 10 * HOUR),
        // Uploaded after the manifest: a build still running, so not flagged.
        file("users/ann/sites/garden/assets/new.jpg", 60, T + 1000),
        file("users/ann/sites/garden/_meta/manifest.json", 5, T),
      ],
      sites,
      new Map([["users/ann/sites/garden", manifest]])
    );
    expect(r.leftovers.unused).toEqual({ bytes: 420, files: 2, sites: 1 });
    expect(r.sites[0]).toMatchObject({ unusedBytes: 420, unusedFiles: 2, files: 6, bytes: 885, checked: true });
    expect(r.unchecked).toEqual({ sites: 0, bytes: 0 });
  });

  it("without a manifest, flags only pages much older than index.html and leaves images alone", () => {
    const r = summarizeBlobUsage(
      [
        file("users/bob/sites/notes/index.html", 100, T),
        file("users/bob/sites/notes/block-1.html", 10, T - 60 * 1000),
        file("users/bob/sites/notes/block-2.html", 30, T - 5 * HOUR),
        file("users/bob/sites/notes/assets/x.png", 900, T - 5 * HOUR),
      ],
      sites,
      new Map()
    );
    expect(r.leftovers.unused).toEqual({ bytes: 30, files: 1, sites: 1 });
    expect(r.unchecked).toEqual({ sites: 1, bytes: 1040 });
  });

  it("sorts sites by size and keeps the top 15", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: `id${i}`,
      subdomain: `s${i}`,
      arenaUsername: "u",
      liveFolder: null,
    }));
    const r = summarizeBlobUsage(
      many.map((s, i) => file(`users/u/sites/${s.subdomain}/index.html`, i + 1)),
      many,
      new Map()
    );
    expect(r.siteCount).toBe(20);
    expect(r.sites).toHaveLength(15);
    expect(r.sites[0].subdomain).toBe("s19");
  });
});

describe("live folders", () => {
  it("reads the folder a site is served from", () => {
    expect(liveFolderFromBlobUrl("https://x.private.blob.vercel-storage.com/users/ann/sites/garden/index.html")).toBe(
      "users/ann/sites/garden"
    );
    expect(liveFolderFromBlobUrl("https://x.private.blob.vercel-storage.com/sites/old/index.html")).toBe("sites/old");
    expect(liveFolderFromBlobUrl(null)).toBeNull();
  });

  it("never counts the folder a site is still served from as leftover", () => {
    const r = summarizeBlobUsage(
      [
        // Served from the folder under the owner's previous Are.na username.
        file("users/ann-old/sites/garden/index.html", 100),
        file("users/ann-old/sites/garden/assets/a.jpg", 900),
        // Older layout, still live for site s2.
        file("sites/notes/index.html", 40),
        // Older layout nobody serves from any more.
        file("sites/gone/index.html", 8),
      ],
      [
        { ...sites[0], liveFolder: "users/ann-old/sites/garden" },
        { ...sites[1], liveFolder: "sites/notes" },
      ],
      new Map()
    );
    expect(r.leftovers.deletedSites.files).toBe(0);
    expect(r.leftovers.other).toEqual({ bytes: 8, files: 1 });
    expect(r.sites.map((s) => [s.subdomain, s.bytes])).toEqual([
      ["garden", 1000],
      ["notes", 40],
    ]);
  });
});
