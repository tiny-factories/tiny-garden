import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse, after } from "next/server";
import { ArenaClient } from "@/lib/arena";
import { buildSite } from "@/lib/build";
import { prisma } from "@/lib/db";
import { isKnownTemplateSlug } from "@/lib/templates-manifest";
import { getRequestAuth } from "@/lib/request-auth";
import { guardAndRecordBuild } from "@/lib/build-limits";
import { cleanupSiteResources } from "@/lib/site-cleanup";
import { purgeSiteCache } from "@/lib/site-cache";
import { normalizeLangTag } from "@/lib/site-seo";

export const maxDuration = 120;

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(_req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", code: "unauthorized" },
      { status: 401 }
    );
  }

  const { id } = await params;

  const site = await prisma.site.findUnique({
    where: { id },
    include: { user: { select: { arenaUsername: true } } },
  });
  if (!site || site.userId !== auth.userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Custom domain on Vercel, built HTML/assets in Blob, local generated/ output
  await cleanupSiteResources({
    subdomain: site.subdomain,
    customDomain: site.customDomain,
    // Build writes blobs under the DB username (it may differ from the session's).
    arenaUsername: site.user.arenaUsername,
  });

  await prisma.site.delete({ where: { id } });
  return NextResponse.json({ success: true });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", code: "unauthorized" },
      { status: 401 }
    );
  }

  const { id } = await params;
  const body = await req.json();

  const site = await prisma.site.findUnique({ where: { id } });
  if (!site || site.userId !== auth.userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const data: Record<string, unknown> = {};
  if (typeof body.published === "boolean") data.published = body.published;
  if (typeof body.template === "string" && body.template) {
    if (!(await isKnownTemplateSlug(body.template))) {
      return NextResponse.json({ error: "Invalid template" }, { status: 400 });
    }
    data.template = body.template;
  }

  if (typeof body.noindex === "boolean") data.noindex = body.noindex;
  if (typeof body.allowAiTraining === "boolean") data.allowAiTraining = body.allowAiTraining;
  if (typeof body.showOnExplore === "boolean") data.showOnExplore = body.showOnExplore;
  let langChanged = false;
  if (body.lang !== undefined) {
    const lang = normalizeLangTag(body.lang);
    if (!lang) {
      return NextResponse.json({ error: "Invalid language tag (e.g. en, fr, pt-BR)" }, { status: 400 });
    }
    data.lang = lang;
    langChanged = lang !== site.lang;
  }

  let channelChanged = false;
  if (typeof body.channelSlug === "string" && body.channelSlug.trim()) {
    const nextSlug = body.channelSlug.trim();
    if (nextSlug !== site.channelSlug) {
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: auth.userId },
        select: { arenaToken: true },
      });
      try {
        const client = new ArenaClient(user.arenaToken);
        const channel = await client.getChannel(nextSlug);
        data.channelSlug = channel.slug;
        data.channelTitle = channel.title;
        // The old channel's error (often arena:404) no longer applies; the background
        // rebuild below sets a fresh one if the new channel fails too.
        data.lastBuildError = null;
        channelChanged = true;
      } catch {
        return NextResponse.json(
          {
            error:
              "That channel could not be loaded. Check the slug or your access on Are.na.",
          },
          { status: 400 }
        );
      }
    }
  }

  const updated = await prisma.site.update({
    where: { id },
    data,
  });
  // Explore (and the homepage's featured sites) list published, indexable, opted-in sites.
  const listingChanged = (["published", "noindex", "showOnExplore"] as const).some(
    (k) => typeof data[k] === "boolean" && data[k] !== site[k]
  );
  if (listingChanged) {
    revalidatePath("/explore");
    if (site.featured) revalidatePath("/");
  }
  if (typeof data.published === "boolean" && data.published !== site.published) {
    await purgeSiteCache(site.subdomain, { hard: !data.published });
  } else if (
    (typeof data.noindex === "boolean" && data.noindex !== site.noindex) ||
    (typeof data.allowAiTraining === "boolean" && data.allowAiTraining !== site.allowAiTraining)
  ) {
    // robots.txt and X-Robots-Tag are computed at serve time — just drop cached copies.
    await purgeSiteCache(site.subdomain);
  }

  // <html lang> is written into the built HTML, so a language change needs a rebuild.
  if (channelChanged || (langChanged && site.lastBuiltAt)) {
    const source = channelChanged ? "channel_change" : "settings_change";
    const buildGuard = await guardAndRecordBuild({
      siteId: id,
      userId: auth.userId,
      trigger: `${auth.method === "token" ? "cli" : "web"}_${source}`,
    });
    if (!buildGuard.allowed) {
      return NextResponse.json({
        ...updated,
        buildSkipped: { code: buildGuard.code, message: buildGuard.message },
      });
    }
    after(() =>
      buildSite(id).catch((err) => {
        console.error(`Rebuild after ${source} failed`, id, err);
      })
    );
  }

  return NextResponse.json(updated);
}
