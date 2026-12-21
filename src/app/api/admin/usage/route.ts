import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getAiUsage, getBuildActivity, getDatabaseStats, getNeonUsage } from "@/lib/admin-usage";
import { getUmamiOverview } from "@/lib/umami-stats";

const ALLOWED_DAYS = new Set([7, 30, 90]);

/** Admin → Usage: traffic (Umami), AI spend, build activity, database size and Neon usage. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { isAdmin: true },
  });
  if (!user?.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const requested = Number(req.nextUrl.searchParams.get("days"));
  const days = ALLOWED_DAYS.has(requested) ? requested : 30;

  // Each section fails on its own, so one slow or broken source doesn't blank the page.
  const settle = async <T,>(p: Promise<T>) => {
    try {
      return { ok: true as const, data: await p };
    } catch (e) {
      console.error("admin/usage:", e);
      return { ok: false as const, error: e instanceof Error ? e.message : "Failed to load" };
    }
  };
  const [traffic, ai, builds, database, neon] = await Promise.all([
    settle(getUmamiOverview(days)),
    settle(getAiUsage(days)),
    settle(getBuildActivity(days)),
    settle(getDatabaseStats()),
    settle(getNeonUsage()),
  ]);

  return NextResponse.json(
    { days, traffic, ai, builds, database, neon },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
