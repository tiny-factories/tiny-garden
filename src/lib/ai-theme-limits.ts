import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

/**
 * Rate limits for AI theme generation (each request is one Anthropic call).
 * Admins bypass entirely. Friends count as "pro".
 */
const DAILY_LIMITS: Record<string, number> = {
  free: 10,
  pro: 60,
  studio: 150,
};
const BURST_WINDOW_SECONDS = 60;
const BURST_LIMIT = 5;

export interface AiThemeUsage {
  used: number;
  limit: number;
}

export type AiThemeGuardResult =
  | { allowed: true; usage: AiThemeUsage | null }
  | {
      allowed: false;
      status: number;
      code: "ai_rate_limited" | "ai_quota_exceeded" | "ai_limits_unavailable";
      message: string;
      retryAfterSeconds?: number;
      usage?: AiThemeUsage;
    };

export function getDailyAiThemeLimit(plan: string, isFriend: boolean): number {
  if (isFriend) return Math.max(DAILY_LIMITS.pro, DAILY_LIMITS[plan] ?? 0);
  return DAILY_LIMITS[plan] ?? DAILY_LIMITS.free;
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function secondsUntilUtcMidnight(now: Date): number {
  const next = startOfUtcDay(now).getTime() + 24 * 60 * 60 * 1000;
  return Math.ceil((next - now.getTime()) / 1000);
}

/**
 * Checks limits and, when allowed, records the request (before the model call,
 * so failed or abandoned generations still count — they still cost tokens).
 */
export async function claimAiThemeRequest(input: {
  userId: string;
  plan: string;
  isAdmin: boolean;
  isFriend: boolean;
}): Promise<AiThemeGuardResult> {
  if (input.isAdmin) return { allowed: true, usage: null };

  const limit = getDailyAiThemeLimit(input.plan, input.isFriend);
  const now = new Date();

  try {
    const [usedToday, recent] = await Promise.all([
      prisma.aiThemeRequest.count({
        where: { userId: input.userId, createdAt: { gte: startOfUtcDay(now) } },
      }),
      prisma.aiThemeRequest.findMany({
        where: {
          userId: input.userId,
          createdAt: { gte: new Date(now.getTime() - BURST_WINDOW_SECONDS * 1000) },
        },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
    ]);

    if (usedToday >= limit) {
      return {
        allowed: false,
        status: 429,
        code: "ai_quota_exceeded",
        message:
          input.plan === "free" && !input.isFriend
            ? `You've used all ${limit} AI designs for today. Upgrade for more, or try again tomorrow.`
            : `You've used all ${limit} AI designs for today. Try again tomorrow.`,
        retryAfterSeconds: secondsUntilUtcMidnight(now),
        usage: { used: usedToday, limit },
      };
    }

    if (recent.length >= BURST_LIMIT) {
      const oldest = recent[0].createdAt.getTime();
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + BURST_WINDOW_SECONDS * 1000 - now.getTime()) / 1000)
      );
      return {
        allowed: false,
        status: 429,
        code: "ai_rate_limited",
        message: `Slow down a little — try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
        usage: { used: usedToday, limit },
      };
    }

    await prisma.aiThemeRequest.create({ data: { userId: input.userId } });
    return { allowed: true, usage: { used: usedToday + 1, limit } };
  } catch (e) {
    // Fail closed for non-admins (e.g. migration not yet applied): no unmetered model calls.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") {
      console.error("ai-theme-limits: AiThemeRequest table missing — run prisma migrate deploy");
    } else {
      console.error("ai-theme-limits:", e);
    }
    return {
      allowed: false,
      status: 503,
      code: "ai_limits_unavailable",
      message: "AI design is temporarily unavailable. Try again later.",
    };
  }
}

/** Current usage without claiming a request (for showing "N left today"). */
export async function getAiThemeUsage(input: {
  userId: string;
  plan: string;
  isAdmin: boolean;
  isFriend: boolean;
}): Promise<AiThemeUsage | null> {
  if (input.isAdmin) return null;
  const limit = getDailyAiThemeLimit(input.plan, input.isFriend);
  try {
    const used = await prisma.aiThemeRequest.count({
      where: { userId: input.userId, createdAt: { gte: startOfUtcDay(new Date()) } },
    });
    return { used, limit };
  } catch {
    return null;
  }
}
