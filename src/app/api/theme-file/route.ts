import { NextRequest, NextResponse } from "next/server";
import { parseAiThemeJson } from "@/lib/ai-site-theme";
import { buildThemeGuide } from "@/lib/theme-file";
import { isKnownTemplateSlug } from "@/lib/templates-manifest";

/**
 * Theme file download (Markdown). Public so agents can fetch it by URL:
 *   GET  /api/theme-file?template=blog        — default theme for a template
 *   POST /api/theme-file { template, theme }  — the theme currently in the editor
 */
async function respond(req: NextRequest, template: string, theme: unknown) {
  if (!template || !(await isKnownTemplateSlug(template))) {
    return NextResponse.json({ error: "Invalid template" }, { status: 400 });
  }
  let parsed = null;
  if (theme && typeof theme === "object") {
    try {
      parsed = parseAiThemeJson(JSON.stringify(theme));
    } catch {
      parsed = null;
    }
  }
  const md = await buildThemeGuide({
    templateSlug: template,
    theme: parsed,
    siteUrl: req.nextUrl.origin,
  });
  return new NextResponse(md, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="tiny-garden-theme-${template}.md"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: NextRequest) {
  return respond(req, req.nextUrl.searchParams.get("template")?.trim() ?? "", null);
}

export async function POST(req: NextRequest) {
  let body: { template?: unknown; theme?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const template = typeof body.template === "string" ? body.template.trim() : "";
  return respond(req, template, body.theme);
}
