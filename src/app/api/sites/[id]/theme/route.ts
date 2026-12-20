import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRequestAuth } from "@/lib/request-auth";
import { isSafeCssColor } from "@/lib/css-safety";

/** Built-in font key (e.g. "system") or Google Font token ("gf:Source Serif 4"). */
const SAFE_FONT_TOKEN = /^(gf:[A-Za-z0-9 ]{1,64}|[a-z0-9-]{1,32})$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(req);
  if (!auth)
    return NextResponse.json(
      { error: "Unauthorized", code: "unauthorized" },
      { status: 401 }
    );

  const { id } = await params;
  const site = await prisma.site.findUnique({
    where: { id },
    select: { themeColors: true, themeFonts: true, userId: true },
  });

  if (!site || site.userId !== auth.userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({
    colors: site.themeColors ? JSON.parse(site.themeColors) : null,
    fonts: site.themeFonts ? JSON.parse(site.themeFonts) : null,
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(req);
  if (!auth)
    return NextResponse.json(
      { error: "Unauthorized", code: "unauthorized" },
      { status: 401 }
    );

  const { id } = await params;

  // Check plan — only admin, friend, pro, studio can customize themes
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.userId },
    include: { subscription: true },
  });

  const plan = user.subscription?.plan || "free";
  const canCustomize = user.isAdmin || user.isFriend || plan === "pro" || plan === "studio";
  if (!canCustomize) {
    return NextResponse.json(
      { error: "Upgrade to Pro to customize themes." },
      { status: 403 }
    );
  }

  const site = await prisma.site.findUnique({ where: { id } });
  if (!site || site.userId !== auth.userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { colors, fonts } = await req.json();

  // Values end up interpolated into CSS; reject anything that isn't a plain color / font token.
  if (colors != null) {
    if (typeof colors !== "object" || Array.isArray(colors)) {
      return NextResponse.json({ error: "Invalid colors" }, { status: 400 });
    }
    for (const v of Object.values(colors as Record<string, unknown>)) {
      if (v != null && v !== "" && !isSafeCssColor(v)) {
        return NextResponse.json({ error: "Invalid color value" }, { status: 400 });
      }
    }
  }
  if (fonts != null) {
    if (typeof fonts !== "object" || Array.isArray(fonts)) {
      return NextResponse.json({ error: "Invalid fonts" }, { status: 400 });
    }
    for (const v of Object.values(fonts as Record<string, unknown>)) {
      if (v != null && v !== "" && !(typeof v === "string" && SAFE_FONT_TOKEN.test(v))) {
        return NextResponse.json({ error: "Invalid font value" }, { status: 400 });
      }
    }
  }

  await prisma.site.update({
    where: { id },
    data: {
      themeColors: colors ? JSON.stringify(colors) : null,
      themeFonts: fonts ? JSON.stringify(fonts) : null,
    },
  });

  return NextResponse.json({ success: true });
}
