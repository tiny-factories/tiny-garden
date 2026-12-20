import { NextRequest, NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/request-auth";
import { parseThemeFile } from "@/lib/theme-file";
import { isKnownTemplateSlug } from "@/lib/templates-manifest";

/** Parse an uploaded theme (.md theme file, .json or .css) into a validated theme. */
export async function POST(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
  }
  let body: { text?: unknown; filename?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text : "";
  const filename = typeof body.filename === "string" ? body.filename : "theme.md";
  if (!text.trim()) {
    return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  }
  try {
    const result = parseThemeFile(text, filename);
    const template =
      result.template && (await isKnownTemplateSlug(result.template)) ? result.template : null;
    return NextResponse.json({ ...result, template });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Couldn't read that theme file." },
      { status: 400 }
    );
  }
}
