// Dropbox source provider: a Dropbox folder → a site's blocks.
// Bytes are mirrored to blob storage by build.ts, so temporary links (4h) are fine.

import { DropboxClient } from "../dropbox";
import { fileToTemplateBlock, sortSourceFilesByName, type SourceFile } from "./blocks";
import type { BuildContext, BuildSource, ProviderContainer, SourceProvider } from "./types";
import type { ConnectedAccount } from "@prisma/client";

async function fetchBuildSource(ctx: BuildContext): Promise<BuildSource> {
  const { site, account } = ctx;
  if (!account) throw new Error("Dropbox site is missing a connected account");
  const folderPath = site.containerRef;
  if (folderPath == null) throw new Error("Dropbox site is missing containerRef (folder path)");

  const client = new DropboxClient(account.accessToken);
  const entries = (await client.listFolder(folderPath)).filter((e) => e.tag === "file");
  const ordered = sortSourceFilesByName(entries);

  // One temp link per file. Fine while scaffolding; batch/parallelize later if needed.
  const files: SourceFile[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i];
    const url = await client.getTemporaryLink(e.path_lower);
    files.push({
      id: e.id || e.path_lower,
      name: e.name,
      url,
      size: e.size,
      position: i,
      createdAt: e.client_modified,
      updatedAt: e.server_modified,
    });
  }

  const title = site.containerTitle || folderName(folderPath) || "Dropbox folder";
  return {
    channel: {
      title,
      slug: site.subdomain,
      description: "",
      user: { name: account.displayName || "", slug: "", avatar_url: "" },
      created_at: new Date(0).toISOString(),
      updated_at: new Date(0).toISOString(),
      length: files.length,
    },
    blocks: files.map(fileToTemplateBlock),
    channelCss: null,
  };
}

async function listContainers(account: ConnectedAccount | null): Promise<ProviderContainer[]> {
  if (!account) return [];
  const client = new DropboxClient(account.accessToken);
  // Top-level folders only, for a first-pass picker. Nested browsing is a follow-up.
  const entries = await client.listFolder("");
  return entries
    .filter((e) => e.tag === "folder")
    .map((e) => ({ ref: e.path_lower, title: e.name }));
}

async function changeToken(ctx: BuildContext): Promise<string | null> {
  const { site, account } = ctx;
  if (!account || site.containerRef == null) return null;
  // Dropbox folder cursor advances whenever the folder changes.
  return new DropboxClient(account.accessToken).getLatestCursor(site.containerRef);
}

function folderName(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] || "";
}

export const dropboxProvider: SourceProvider = {
  id: "dropbox",
  label: "Dropbox",
  requiresConnectedAccount: true,
  fetchBuildSource,
  listContainers,
  changeToken,
};
