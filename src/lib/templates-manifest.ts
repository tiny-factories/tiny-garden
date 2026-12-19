import fs from "fs/promises";
import path from "path";

export interface TemplateListItem {
  id: string;
  name: string;
  description: string;
  /**
   * Retired template (`"hidden": true` in meta.json): left out of every picker and
   * the public gallery, but still valid for builds so existing sites keep working.
   */
  hidden: boolean;
}

/**
 * All template folders that include meta.json, sorted by display name.
 * Used by /api/templates, the /templates preview page, and validation on site create/update.
 */
export async function loadTemplatesFromDisk(): Promise<TemplateListItem[]> {
  // The template set is fixed per deploy: read ~20 meta.json files once per instance.
  // Dev re-reads every call so new template folders show up without a restart.
  if (process.env.NODE_ENV !== "production") return readTemplatesFromDisk();
  manifestPromise ??= readTemplatesFromDisk();
  return manifestPromise;
}

let manifestPromise: Promise<TemplateListItem[]> | undefined;

async function readTemplatesFromDisk(): Promise<TemplateListItem[]> {
  const templatesDir = path.join(process.cwd(), "templates");

  try {
    const entries = await fs.readdir(templatesDir, { withFileTypes: true });
    const templates: TemplateListItem[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const metaPath = path.join(templatesDir, entry.name, "meta.json");
        const meta = JSON.parse(await fs.readFile(metaPath, "utf-8")) as {
          name?: string;
          description?: string;
          hidden?: boolean;
        };
        templates.push({
          id: entry.name,
          name: typeof meta.name === "string" ? meta.name : entry.name,
          description: typeof meta.description === "string" ? meta.description : "",
          hidden: meta.hidden === true,
        });
      } catch {
        // skip directories without readable meta.json
      }
    }

    templates.sort((a, b) => a.name.localeCompare(b.name, "en"));
    return templates;
  } catch {
    return [];
  }
}

/** Templates offered for new sites and shown in the gallery (excludes retired ones). */
export async function loadPickableTemplates(): Promise<TemplateListItem[]> {
  return (await loadTemplatesFromDisk()).filter((t) => !t.hidden);
}

/** Includes retired templates on purpose: existing sites on them must still build. */
export async function isKnownTemplateSlug(slug: string): Promise<boolean> {
  if (!slug || typeof slug !== "string") return false;
  const list = await loadTemplatesFromDisk();
  return list.some((t) => t.id === slug);
}
