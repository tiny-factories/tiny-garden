// Google Drive source provider: a Drive folder → a site's blocks.
//
// ⚠️ DOWNLOAD AUTH: unlike Are.na/Dropbox, Drive's alt=media byte URL requires an
// `Authorization: Bearer` header — a plain fetch() 401s. build.ts's asset mirror
// (downloadAndUploadAsset) currently fetches URLs with no headers. Wiring Drive
// end to end therefore requires threading per-asset request headers through the
// mirror step (see docs/integrations.md open questions). Until then this adapter
// produces correct blocks but their byte URLs won't mirror without that change.

import { DRIVE_FOLDER_MIME, DriveClient } from "../gdrive";
import { fileToTemplateBlock, sortSourceFilesByName, type SourceFile } from "./blocks";
import type { BuildContext, BuildSource, ProviderContainer, SourceProvider } from "./types";
import type { ConnectedAccount } from "@prisma/client";

/** Native Google Docs/Sheets/Slides need files.export, not alt=media — skip for now. */
function isDownloadable(mimeType: string): boolean {
  return !mimeType.startsWith("application/vnd.google-apps.");
}

async function fetchBuildSource(ctx: BuildContext): Promise<BuildSource> {
  const { site, account } = ctx;
  if (!account) throw new Error("Google Drive site is missing a connected account");
  const folderId = site.containerRef;
  if (!folderId) throw new Error("Google Drive site is missing containerRef (folder id)");

  const client = new DriveClient(account.accessToken);
  const children = (await client.listFolderChildren(folderId)).filter(
    (f) => f.mimeType !== DRIVE_FOLDER_MIME && isDownloadable(f.mimeType)
  );
  const ordered = sortSourceFilesByName(children);

  const files: SourceFile[] = ordered.map((f, i) => ({
    id: f.id,
    name: f.name,
    url: client.downloadUrl(f.id), // requires bearer auth — see file header note
    contentType: f.mimeType,
    size: f.size,
    width: f.imageMediaMetadata?.width || f.videoMediaMetadata?.width,
    height: f.imageMediaMetadata?.height || f.videoMediaMetadata?.height,
    position: i,
    updatedAt: f.modifiedTime,
    sourceUrl: `https://drive.google.com/file/d/${f.id}/view`,
  }));

  const title = site.containerTitle || "Google Drive folder";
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

/**
 * With drive.file, we can only see folders the user granted via the Google Picker,
 * so there's no server-side "list all folders" — the Picker returns the folder id
 * directly at connect/new-site time. Returning [] here is intentional.
 */
async function listContainers(_account: ConnectedAccount | null): Promise<ProviderContainer[]> {
  return [];
}

export const gdriveProvider: SourceProvider = {
  id: "gdrive",
  label: "Google Drive",
  requiresConnectedAccount: true,
  fetchBuildSource,
  listContainers,
};
