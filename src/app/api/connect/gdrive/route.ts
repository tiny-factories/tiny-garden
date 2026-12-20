import { NextRequest, NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/request-auth";
import { DRIVE_SCOPES, GOOGLE_AUTHORIZE_URL } from "@/lib/gdrive";
import { newOAuthState, setOAuthStateCookie } from "@/lib/providers/oauth-state";

/**
 * Start the Google Drive connect flow (drive.file scope). Folder selection happens
 * later via the Google Picker at new-site time; this step just grants the account.
 */
export async function GET(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    new URL("/api/connect/gdrive/callback", req.nextUrl.origin).toString();
  if (!clientId) {
    return NextResponse.json({ error: "Google OAuth not configured" }, { status: 500 });
  }

  const state = newOAuthState();
  await setOAuthStateCookie("gdrive", state);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    access_type: "offline", // → refresh token
    prompt: "consent", // force refresh_token issuance on re-connect
    include_granted_scopes: "true",
    scope: DRIVE_SCOPES.join(" "),
    state,
  });
  return NextResponse.redirect(`${GOOGLE_AUTHORIZE_URL}?${params.toString()}`);
}
