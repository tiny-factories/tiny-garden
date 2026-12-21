import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getBlobUsage } from "@/lib/blob-usage";

export const maxDuration = 120;

async function requireAdmin() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { isAdmin: true } });
  if (!user?.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return null;
}

async function respond(refresh: boolean) {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    return NextResponse.json(await getBlobUsage({ refresh }), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error("admin/usage/storage:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Storage scan failed" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}

/** Admin → Usage: Vercel Blob storage and leftover files (cached scan, up to 6 hours old). */
export async function GET() {
  return respond(false);
}

/** Rescan now. */
export async function POST() {
  return respond(true);
}
