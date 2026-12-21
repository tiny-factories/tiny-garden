import { NextRequest, NextResponse } from "next/server";
import { takeUsageSnapshot } from "@/lib/analytics";

// Includes a full Blob scan (about 30s for 40K files).
export const maxDuration = 300;

/** Daily: record totals for Admin → Analytics trends (UsageSnapshot). */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  // Fail closed: an unset secret must not make "Bearer undefined" a valid credential.
  if (!cronSecret?.trim() || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await takeUsageSnapshot());
  } catch (e) {
    console.error("[cron/snapshot]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Snapshot failed" }, { status: 500 });
  }
}
