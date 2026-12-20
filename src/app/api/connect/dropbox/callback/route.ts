import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRequestAuth } from "@/lib/request-auth";
import { DropboxClient, exchangeDropboxCode } from "@/lib/dropbox";
import { consumeOAuthStateCookie } from "@/lib/providers/oauth-state";

export async function GET(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code) {
    return NextResponse.redirect(new URL("/sites?connect=dropbox_error", req.url));
  }
  if (!(await consumeOAuthStateCookie("dropbox", state))) {
    return NextResponse.redirect(new URL("/sites?connect=dropbox_state", req.url));
  }

  const redirectUri =
    process.env.DROPBOX_REDIRECT_URI ||
    new URL("/api/connect/dropbox/callback", req.nextUrl.origin).toString();

  try {
    const tokens = await exchangeDropboxCode(code, redirectUri);
    const account = await new DropboxClient(tokens.accessToken).getCurrentAccount();
    const externalId = tokens.accountId || account.account_id;
    const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : null;

    await prisma.connectedAccount.upsert({
      where: {
        userId_provider_externalId: {
          userId: auth.userId,
          provider: "dropbox",
          externalId,
        },
      },
      update: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt,
        scopes: tokens.scope,
        displayName: account.email || account.name?.display_name || null,
      },
      create: {
        userId: auth.userId,
        provider: "dropbox",
        externalId,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt,
        scopes: tokens.scope,
        displayName: account.email || account.name?.display_name || null,
      },
    });
  } catch (err) {
    console.error("Dropbox connect failed:", err);
    return NextResponse.redirect(new URL("/sites?connect=dropbox_error", req.url));
  }

  return NextResponse.redirect(new URL("/sites?connect=dropbox_ok", req.url));
}
