import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRequestAuth } from "@/lib/request-auth";
import { exchangeGoogleCode } from "@/lib/gdrive";
import { consumeOAuthStateCookie } from "@/lib/providers/oauth-state";

async function fetchGoogleUserinfo(
  accessToken: string
): Promise<{ sub: string; email?: string } | null> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return res.json();
}

export async function GET(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code) {
    return NextResponse.redirect(new URL("/sites?connect=gdrive_error", req.url));
  }
  if (!(await consumeOAuthStateCookie("gdrive", state))) {
    return NextResponse.redirect(new URL("/sites?connect=gdrive_state", req.url));
  }

  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    new URL("/api/connect/gdrive/callback", req.nextUrl.origin).toString();

  try {
    const tokens = await exchangeGoogleCode(code, redirectUri);
    const info = await fetchGoogleUserinfo(tokens.accessToken);
    if (!info) throw new Error("Failed to fetch Google userinfo");
    const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : null;

    await prisma.connectedAccount.upsert({
      where: {
        userId_provider_externalId: {
          userId: auth.userId,
          provider: "gdrive",
          externalId: info.sub,
        },
      },
      update: {
        accessToken: tokens.accessToken,
        // Google omits refresh_token unless newly consented; keep any prior one.
        ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
        expiresAt,
        scopes: tokens.scope,
        displayName: info.email || null,
      },
      create: {
        userId: auth.userId,
        provider: "gdrive",
        externalId: info.sub,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt,
        scopes: tokens.scope,
        displayName: info.email || null,
      },
    });
  } catch (err) {
    console.error("Google Drive connect failed:", err);
    return NextResponse.redirect(new URL("/sites?connect=gdrive_error", req.url));
  }

  return NextResponse.redirect(new URL("/sites?connect=gdrive_ok", req.url));
}
