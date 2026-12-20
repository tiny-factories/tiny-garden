import { NextResponse } from "next/server";
import { getSession, clearSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { cancelStripeSubscription, cleanupSiteResources } from "@/lib/site-cleanup";

export const maxDuration = 120;

export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      arenaUsername: true,
      subscription: { select: { stripeSubscriptionId: true, status: true } },
      sites: { select: { subdomain: true, customDomain: true } },
    },
  });
  if (!user) {
    await clearSession();
    return NextResponse.json({ success: true });
  }

  // Stop billing first so a failure later can't leave a paying, deleted account.
  if (user.subscription?.status !== "canceled") {
    await cancelStripeSubscription(user.subscription?.stripeSubscriptionId);
  }

  // Release custom domains (avoids dangling DNS → domain takeover) and delete built files.
  for (const site of user.sites) {
    await cleanupSiteResources({ ...site, arenaUsername: user.arenaUsername });
  }

  // Delete all user data (API tokens + build requests cascade from User)
  await prisma.site.deleteMany({ where: { userId: session.userId } });
  await prisma.subscription.deleteMany({ where: { userId: session.userId } });
  await prisma.user.delete({ where: { id: session.userId } });

  await clearSession();

  return NextResponse.json({ success: true });
}
