// Minimal CSRF state for provider OAuth connect flows: stash a random value in a
// short-lived httpOnly cookie on redirect, verify it on callback.

import crypto from "crypto";
import { cookies } from "next/headers";

const STATE_COOKIE_PREFIX = "oauth_state_";

export function newOAuthState(): string {
  return crypto.randomBytes(16).toString("hex");
}

export async function setOAuthStateCookie(provider: string, state: string): Promise<void> {
  const store = await cookies();
  store.set(`${STATE_COOKIE_PREFIX}${provider}`, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600, // 10 minutes
    path: "/",
  });
}

export async function consumeOAuthStateCookie(
  provider: string,
  received: string | null
): Promise<boolean> {
  const store = await cookies();
  const name = `${STATE_COOKIE_PREFIX}${provider}`;
  const expected = store.get(name)?.value ?? null;
  store.set(name, "", { path: "/", maxAge: 0 });
  if (!received || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
