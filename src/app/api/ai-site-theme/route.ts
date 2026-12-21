import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { generateAiSiteTheme, parseAiThemeJson } from "@/lib/ai-site-theme";
import { isKnownTemplateSlug } from "@/lib/templates-manifest";
import { getRequestAuth } from "@/lib/request-auth";
import {
  claimAiThemeRequest,
  getAiThemeUsage,
  recordAiThemeResult,
} from "@/lib/ai-theme-limits";
import {
  CHANNEL_SLUG_RE,
  getOwnChannelPreview,
  summarizeChannelForTheme,
} from "@/lib/channel-preview";
import type { TokenUsage } from "@/lib/ai-pricing";

export const maxDuration = 120;

const MAX_PROMPT_LEN = 6000;

export async function POST(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized", code: "unauthorized" },
      { status: 401 }
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { isAdmin: true, isFriend: true, subscription: { select: { plan: true } } },
  });
  if (!user) {
    return NextResponse.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
  }
  const limitInput = {
    userId: auth.userId,
    plan: user.subscription?.plan || "free",
    // Admin bypass needs a browser session; personal API tokens never carry admin rights.
    isAdmin: user.isAdmin && auth.method === "session",
    isFriend: user.isFriend,
  };

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      {
        error:
          "AI theme is not configured. Set ANTHROPIC_API_KEY (and optionally ANTHROPIC_MODEL) on the server.",
        code: "ai_unconfigured",
      },
      { status: 503 }
    );
  }

  let body: {
    prompt?: unknown;
    template?: unknown;
    current?: unknown;
    history?: unknown;
    channelSlug?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const prompt =
    typeof body.prompt === "string" ? body.prompt.trim() : "";
  const template =
    typeof body.template === "string" ? body.template.trim() : "";

  if (!prompt || prompt.length > MAX_PROMPT_LEN) {
    return NextResponse.json(
      { error: "Prompt must be 1–6000 characters." },
      { status: 400 }
    );
  }

  if (!template || !(await isKnownTemplateSlug(template))) {
    return NextResponse.json({ error: "Invalid template" }, { status: 400 });
  }

  // Optional refinement context. `current` is re-validated through the same
  // coercion as model output so arbitrary client JSON never reaches the prompt raw.
  let current = null;
  if (body.current && typeof body.current === "object") {
    try {
      current = parseAiThemeJson(JSON.stringify(body.current));
    } catch {
      current = null;
    }
  }
  const history = Array.isArray(body.history)
    ? body.history
        .filter((h): h is string => typeof h === "string" && h.trim().length > 0)
        .slice(-8)
        .map((h) => h.trim().slice(0, 1000))
    : [];

  const guard = await claimAiThemeRequest({ ...limitInput, template });
  if (!guard.allowed) {
    return NextResponse.json(
      { error: guard.message, code: guard.code, usage: guard.usage ?? null },
      {
        status: guard.status,
        headers: guard.retryAfterSeconds
          ? { "Retry-After": String(guard.retryAfterSeconds) }
          : undefined,
      }
    );
  }

  // Describe the owner's channel so the design suits the content. Optional: the theme still
  // generates if Are.na is slow or the channel can't be read.
  let channelSummary: string | null = null;
  const channelSlug = typeof body.channelSlug === "string" ? body.channelSlug.trim() : "";
  if (channelSlug && CHANNEL_SLUG_RE.test(channelSlug) && auth.arenaToken) {
    try {
      const data = await getOwnChannelPreview(auth.userId, auth.arenaToken, channelSlug);
      channelSummary = summarizeChannelForTheme(data);
    } catch (err) {
      console.warn(`ai-site-theme: couldn't read channel "${channelSlug}":`, err);
    }
  }

  const startedAt = Date.now();
  // Filled in by onUsage once the model responds.
  const served: { model?: string; usage?: TokenUsage } = {};
  try {
    const result = await generateAiSiteTheme({
      userPrompt: prompt,
      templateSlug: template,
      current,
      history,
      channelSummary,
      onUsage: (info) => Object.assign(served, info),
    });
    await recordAiThemeResult(guard.requestId, {
      status: "ok",
      model: served.model,
      usage: served.usage,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ...result, usage: guard.usage });
  } catch (e) {
    console.error("ai-site-theme:", e);
    await recordAiThemeResult(guard.requestId, {
      status: "error",
      model: served.model,
      usage: served.usage,
      durationMs: Date.now() - startedAt,
    });
    const message = e instanceof Error ? e.message : "AI request failed";
    return NextResponse.json(
      { error: message, code: "ai_error" },
      { status: 502 }
    );
  }
}

/** Today's AI usage for the signed-in user (`usage: null` = unlimited). */
export async function GET(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
  }
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { isAdmin: true, isFriend: true, subscription: { select: { plan: true } } },
  });
  if (!user) {
    return NextResponse.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
  }
  const usage = await getAiThemeUsage({
    userId: auth.userId,
    plan: user.subscription?.plan || "free",
    isAdmin: user.isAdmin && auth.method === "session",
    isFriend: user.isFriend,
  });
  return NextResponse.json({
    available: Boolean(process.env.ANTHROPIC_API_KEY),
    usage,
  });
}
