import type { MetadataRoute } from "next";
import { APP_URL } from "@/lib/seo";
import { loadPickableTemplates } from "@/lib/templates-manifest";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }[] = [
    { path: "", priority: 1, changeFrequency: "weekly" },
    { path: "/templates", priority: 0.8, changeFrequency: "weekly" },
    { path: "/explore", priority: 0.7, changeFrequency: "daily" },
    { path: "/docs", priority: 0.6, changeFrequency: "monthly" },
    { path: "/about", priority: 0.5, changeFrequency: "monthly" },
    { path: "/cli", priority: 0.5, changeFrequency: "monthly" },
  ];
  const templates = await loadPickableTemplates();
  return [
    ...pages.map((p) => ({
      url: `${APP_URL}${p.path || "/"}`,
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })),
    ...templates.map((t) => ({
      url: `${APP_URL}/templates/${t.id}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}
