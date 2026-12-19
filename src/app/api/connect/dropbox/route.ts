import { NextRequest, NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/request-auth";
import { DROPBOX_AUTHORIZE_URL, DROPBOX_SCOPES } from "@/lib/dropbox";
import { newOAuthState, setOAuthStateCookie } from "@/lib/providers/oauth-state";

/** Start the Dropbox connect flow. Requires an existing (Are.na) login. */
export async function GET(req: NextRequest) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const clientId = process.env.DROPBOX_CLIENT_ID;
  const redirectUri =
    process.env.DROPBOX_REDIRECT_URI ||
    new URL("/api/connect/dropbox/callback", req.nextUrl.origin).toString();
  if (!clientId) {
    return NextResponse.json({ error: "Dropbox OAuth not configured" }, { status: 500 });
  }

  const state = newOAuthState();
  await setOAuthStateCookie("dropbox", state);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    token_access_type: "offline", // → refresh token for background rebuilds
    scope: DROPBOX_SCOPES.join(" "),
    state,
  });
  return NextResponse.redirect(`${DROPBOX_AUTHORIZE_URL}?${params.toString()}`);
}
