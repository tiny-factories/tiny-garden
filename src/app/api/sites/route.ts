import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/db";
import { seedFromSubdomain } from "@/lib/garden-icon";
import { buildSite } from "@/lib/build";
import { isKnownTemplateSlug } from "@/lib/templates-manifest";
import { getRequestAuth } from "@/lib/request-auth";
import { themeToDbFields } from "@/lib/ai-site-theme";
import { discordTeamNotify } from "@/lib/discord-team-notify";
import { validateSubdomain } from "@/lib/subdomain";
import { guardAndRecordBuild } from "@/lib/build-limits";

// POST returns quickly but runs buildSite in after(); that work shares this invocation’s limit.
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
  }

  const sites = await prisma.site.findMany({
    where: { userId: auth.userId },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(sites);
}

export async function POST(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
  }

  const { channelSlug, channelTitle, template, subdomain: rawSubdomain, initialTheme } =
    await req.json();

  if (!channelSlug || !template || !rawSubdomain) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const subdomainCheck = validateSubdomain(rawSubdomain);
  if (!subdomainCheck.ok) {
    return NextResponse.json({ error: subdomainCheck.error }, { status: 400 });
  }
  const subdomain = subdomainCheck.value;

  if (!(await isKnownTemplateSlug(template))) {
    return NextResponse.json({ error: "Invalid template" }, { status: 400 });
  }

  // Check site limit based on plan
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.userId },
    include: { subscription: true, sites: true },
  });

  const plan = user.subscription?.plan || "free";

  const limits: Record<string, number> = { free: 3, pro: Infinity, studio: 50 };
  const limit = limits[plan] ?? 3;

  if (!user.isAdmin && !user.isFriend && user.sites.length >= limit) {
    return NextResponse.json(
      { error: `Your ${plan} plan allows ${limit} sites. Upgrade for more.` },
      { status: 403 }
    );
  }

  // Check subdomain availability
  const existing = await prisma.site.findUnique({ where: { subdomain } });
  if (existing) {
    return NextResponse.json({ error: "Subdomain taken" }, { status: 409 });
  }

  let themePayload: {
    themeColors: string;
    themeFonts: string;
    customCss?: string;
  } | undefined;
  if (initialTheme !== undefined && initialTheme !== null) {
    if (!user.isAdmin) {
      return NextResponse.json(
        { error: "Initial theme is only available for admins." },
        { status: 403 }
      );
    }
    const parsed = themeToDbFields(initialTheme);
    if (!parsed) {
      return NextResponse.json(
        { error: "Invalid initial theme payload" },
        { status: 400 }
      );
    }
    themePayload = parsed;
  }

  const site = await prisma.site.create({
    data: {
      subdomain,
      channelSlug,
      channelTitle: channelTitle || channelSlug,
      template,
      iconSeed: seedFromSubdomain(subdomain),
      userId: auth.userId,
      ...(themePayload && {
        themeColors: themePayload.themeColors,
        themeFonts: themePayload.themeFonts,
        ...(themePayload.customCss
          ? { customCss: themePayload.customCss }
          : {}),
      }),
    },
  });

  const appBase = req.nextUrl.origin;
  const siteDomain = process.env.NEXT_PUBLIC_SITE_DOMAIN || "tiny.garden";
  const liveUrl = `https://${site.subdomain}.${siteDomain}`;

  after(() =>
    discordTeamNotify({
      title: "New tiny.garden site",
      description: `**${site.subdomain}** · channel \`${site.channelSlug}\` · \`${site.template}\``,
      url: `${appBase}/sites/${site.id}`,
      color: 0x5865f2,
      fields: [
        { name: "Owner", value: user.arenaUsername, inline: true },
        { name: "Live", value: liveUrl, inline: false },
      ],
    })
  );

  const buildGuard = await guardAndRecordBuild({
    siteId: site.id,
    userId: auth.userId,
    trigger: auth.method === "token" ? "cli_create" : "web_create",
  });
  if (buildGuard.allowed) {
    after(() =>
      buildSite(site.id).catch((err) => {
        console.error("Initial build failed for site", site.id, err);
      })
    );
  }

  return NextResponse.json(
    buildGuard.allowed
      ? site
      : { ...site, buildSkipped: { code: buildGuard.code, message: buildGuard.message } },
    { status: 201 }
  );
}
