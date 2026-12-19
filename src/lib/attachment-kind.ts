// Shared file/attachment classification. Extracted from build.ts so non-Are.na
// providers (Dropbox, Google Drive) can normalize files into the same TemplateBlock
// `attachment` shape without importing build.ts (which would create a cycle).

/** Attachment content classes understood by templates. Mirrors TemplateBlock.attachment.kind. */
export type AttachmentKind =
  | "image"
  | "gif"
  | "video"
  | "pdf"
  | "model"
  | "audio"
  | "text"
  | "archive"
  | "other";

export function pickFirstNonEmpty(
  ...values: Array<string | null | undefined>
): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

export function getFileExtension(value: string): string {
  if (!value) return "";
  const cleaned = value.split("#")[0]?.split("?")[0] || "";
  const dot = cleaned.lastIndexOf(".");
  if (dot < 0) return "";
  return cleaned.slice(dot + 1).toLowerCase();
}

const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm", "ogv", "m4v"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac"]);
const MODEL_EXTENSIONS = new Set(["stl", "obj", "glb", "gltf", "ply", "fbx", "usd", "usdz", "3mf"]);
const TEXT_EXTENSIONS = new Set(["txt", "md", "markdown", "csv", "json", "xml", "yaml", "yml", "rtf", "doc", "docx"]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "rar", "7z", "tar", "gz", "bz2", "xz"]);

export function classifyAttachment(contentType: string, extension: string): AttachmentKind {
  const ct = contentType.toLowerCase();
  const ext = extension.toLowerCase();

  if (ct.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "svg", "avif", "heic", "heif", "gif"].includes(ext)) {
    if (ct === "image/gif" || ext === "gif") return "gif";
    return "image";
  }
  if (ct.startsWith("video/") || VIDEO_EXTENSIONS.has(ext)) return "video";
  if (ct === "application/pdf" || ext === "pdf") return "pdf";
  if (ct.startsWith("audio/") || AUDIO_EXTENSIONS.has(ext)) return "audio";
  if (ct.startsWith("model/") || MODEL_EXTENSIONS.has(ext)) return "model";
  if (ct.startsWith("text/") || TEXT_EXTENSIONS.has(ext)) return "text";
  if (ct.includes("zip") || ct.includes("archive") || ARCHIVE_EXTENSIONS.has(ext)) return "archive";
  return "other";
}

export function getAttachmentKindLabel(kind: AttachmentKind): string {
  switch (kind) {
    case "image":
      return "Image";
    case "gif":
      return "GIF";
    case "video":
      return "Video";
    case "pdf":
      return "PDF";
    case "model":
      return "3D Model";
    case "audio":
      return "Audio";
    case "text":
      return "Document";
    case "archive":
      return "Archive";
    default:
      return "File";
  }
}
