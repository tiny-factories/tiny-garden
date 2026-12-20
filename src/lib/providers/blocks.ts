// Turn a provider-agnostic file descriptor into a TemplateBlock, matching the
// shape produced by build.ts's Are.na normalizeBlock(). Shared by the Dropbox and
// Google Drive adapters so every template renders folder files identically.

import type { TemplateBlock } from "../build-core";
import {
  classifyAttachment,
  getAttachmentKindLabel,
  getFileExtension,
  pickFirstNonEmpty,
} from "../attachment-kind";

/** A single file from a cloud folder, already resolved to a fetchable byte URL. */
export interface SourceFile {
  id: string;
  name: string;
  /** Fetchable URL for the bytes — build.ts mirrors this to blob storage. */
  url: string;
  contentType?: string;
  size?: number;
  width?: number;
  height?: number;
  position: number;
  createdAt?: string;
  updatedAt?: string;
  /** Optional link back to the file in the provider's UI. */
  sourceUrl?: string;
}

/**
 * Normalize a folder file into a TemplateBlock. Images become `image` blocks;
 * everything else becomes an `attachment` block (same as Are.na file attachments).
 *
 * TODO: `.md`/`.txt` files should become `text` blocks with rendered markdown —
 * that requires downloading file contents at build time (see docs/integrations.md
 * "Text/markdown as first-class"). For now they surface as `text`-kind attachments.
 */
export function fileToTemplateBlock(file: SourceFile): TemplateBlock {
  const extension = getFileExtension(file.name) || getFileExtension(file.url);
  const contentType = (file.contentType || "").toLowerCase();
  const kind = classifyAttachment(contentType, extension);
  const now = new Date(0).toISOString();

  const base: TemplateBlock = {
    id: file.id,
    type: kind === "image" || kind === "gif" ? "image" : "attachment",
    title: stripExtension(file.name),
    description: "",
    alt: stripExtension(file.name),
    created_at: file.createdAt || now,
    updated_at: file.updatedAt || file.createdAt || now,
    position: file.position,
    source_url: file.sourceUrl || file.url,
    comment_count: 0,
    arena_url: "",
  };

  if (kind === "image" || kind === "gif") {
    base.image = {
      original: file.url,
      large: file.url,
      square: file.url,
      display: file.url,
      ...(file.width && file.height ? { width: file.width, height: file.height } : {}),
    };
    return base;
  }

  // image/gif already returned above, so this is a non-visual attachment.
  const kindLabel = getAttachmentKindLabel(kind);
  const displayName = pickFirstNonEmpty(base.title, file.name, "Attachment");
  const previewVideoUrl = kind === "video" ? file.url : "";
  const previewUrl = kind === "video" || kind === "pdf" ? file.url : "";

  base.attachment = {
    url: file.url,
    file_name: file.name,
    file_size: file.size ?? 0,
    content_type: contentType,
    extension,
    kind,
    kind_label: kindLabel,
    type_label: kindLabel,
    display_name: displayName,
    alt_text: displayName,
    preview_url: previewUrl,
    preview_image_url: "",
    preview_image: "",
    preview_video_url: previewVideoUrl,
    has_visual_preview: false,
    is_image: false,
    is_gif: false,
    is_video: kind === "video",
    is_pdf: kind === "pdf",
    is_model: kind === "model",
    is_audio: kind === "audio",
    is_text: kind === "text",
    is_archive: kind === "archive",
  };
  return base;
}

function stripExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * Folder providers give filenames + timestamps, not Are.na's explicit block order.
 * Default convention: case-insensitive filename sort (so `01-…`, `02-…` prefixes
 * order predictably). See docs/integrations.md open question on ordering.
 */
export function sortSourceFilesByName<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  );
}
