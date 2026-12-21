import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getBuilds, getCosts, getGrowth, getOverview, getStorage, getTraffic } from "@/lib/analytics";

// A cold Blob scan lists every file (about 30s for 40K files).
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };

const TABS = {
  overview: () => getOverview(),
  growth: () => getGrowth(),
  traffic: () => getTraffic(),
  costs: () => getCosts(),
  storage: () => getStorage(),
  builds: () => getBuilds(),
} as const;

async function requireAdmin() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { isAdmin: true } });
  if (!user?.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  return null;
}

async function run(load: () => Promise<unknown>) {
  try {
    return NextResponse.json(await load(), { headers: NO_STORE });
  } catch (e) {
    console.error("admin/analytics:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load" },
      { status: 500, headers: NO_STORE }
    );
  }
}

/** Admin → Analytics data, one tab at a time. */
export async function GET(_req: Request, { params }: { params: Promise<{ tab: string }> }) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { tab } = await params;
  const load = TABS[tab as keyof typeof TABS];
  if (!load) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  return run(load);
}

/** POST /api/admin/analytics/storage rescans Blob storage now instead of using the cached scan. */
export async function POST(_req: Request, { params }: { params: Promise<{ tab: string }> }) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { tab } = await params;
  if (tab !== "storage") return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  return run(() => getStorage({ refresh: true }));
}
