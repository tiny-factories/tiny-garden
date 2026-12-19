/**
 * Server-side subdomain rules. The value becomes a DNS label (`<sub>.tiny.garden`), a Blob key
 * segment, and a local `generated/<sub>` path — so it must be a plain lowercase label.
 */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Hosts we use (or may use) for the app itself, plus names that invite phishing. */
const RESERVED = new Set([
  "www", "app", "api", "admin", "dashboard", "account", "accounts", "login", "logout", "auth",
  "oauth", "sso", "signin", "signup", "billing", "pay", "payments", "checkout", "stripe",
  "mail", "email", "smtp", "imap", "pop", "ftp", "cdn", "static", "assets", "blob", "dev",
  "staging", "preview", "test", "beta", "docs", "help", "support", "status", "cli",
  "templates", "sites", "site", "settings", "security", "abuse", "root", "system", "internal",
  "official", "tinygarden", "tiny-garden", "arena", "are-na", "localhost",
]);

export type SubdomainCheck = { ok: true; value: string } | { ok: false; error: string };

export function validateSubdomain(raw: unknown): SubdomainCheck {
  if (typeof raw !== "string") return { ok: false, error: "Subdomain is required" };
  const value = raw.trim().toLowerCase();
  if (!LABEL.test(value)) {
    return {
      ok: false,
      error:
        "Subdomain must be 1–63 characters: lowercase letters, numbers, and hyphens (not at the start or end).",
    };
  }
  if (value.includes("--")) {
    return { ok: false, error: "Subdomain can't contain consecutive hyphens." };
  }
  if (RESERVED.has(value)) return { ok: false, error: "That subdomain is reserved." };
  return { ok: true, value };
}
