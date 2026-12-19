import type { MetadataRoute } from "next";
import { APP_URL } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: { path: string; priority: number; changeFrequency: "weekly" | "monthly" }[] = [
    { path: "", priority: 1, changeFrequency: "weekly" },
    { path: "/templates", priority: 0.8, changeFrequency: "weekly" },
    { path: "/docs", priority: 0.6, changeFrequency: "monthly" },
    { path: "/about", priority: 0.5, changeFrequency: "monthly" },
    { path: "/cli", priority: 0.5, changeFrequency: "monthly" },
  ];
  return pages.map((p) => ({
    url: `${APP_URL}${p.path || "/"}`,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));
}
