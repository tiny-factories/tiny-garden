import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { serveSiteFile } from "@/lib/serve-site";
import { filenameFromVisitorPath } from "@/lib/site-static-html";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ domain: string; path?: string[] }> }
) {
  const { domain, path: pathParts } = await params;
  // Middleware forwards the visitor path; fall back to the catch-all segments.
  const requestedName = filenameFromVisitorPath(
    req.headers.get("x-tiny-garden-site-path") ?? `/${(pathParts ?? []).join("/")}`
  );
  if (requestedName === null) {
    return new NextResponse("Not found", { status: 404 });
  }

  const site = await prisma.site.findUnique({
    where: { customDomain: domain },
    select: {
      blobUrl: true,
      published: true,
      subdomain: true,
      customDomain: true,
      domainVerified: true,
      lastBuiltAt: true,
      noindex: true,
      allowAiTraining: true,
    },
  });

  if (!site?.published || !site.domainVerified) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (site.blobUrl) {
    return serveSiteFile(req, { ...site, blobUrl: site.blobUrl }, requestedName);
  }

  return new NextResponse("Not found", { status: 404 });
}
