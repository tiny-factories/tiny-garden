import crypto from "crypto";
import { resolveTxt } from "dns/promises";

/**
 * Custom-domain ownership proof, issued by tiny.garden (independent of Vercel's own checks,
 * which pass automatically for any domain already pointing at our Vercel project).
 *
 * The token is an HMAC of (siteId, domain), so nothing extra is stored: the owner adds
 * `TXT _tiny-garden.<domain> = tiny-garden-verify=<token>` and we resolve it.
 */
const RECORD_PREFIX = "_tiny-garden";

function secret(): string {
  const s = process.env.DOMAIN_VERIFY_SECRET || process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

export function ownershipTxtValue(siteId: string, domain: string): string {
  const mac = crypto
    .createHmac("sha256", secret())
    .update(`domain-ownership:${siteId}:${domain.toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
  return `tiny-garden-verify=${mac}`;
}

export function ownershipTxtRecord(siteId: string, domain: string) {
  return {
    type: "TXT",
    domain: `${RECORD_PREFIX}.${domain}`,
    value: ownershipTxtValue(siteId, domain),
    reason: "tiny-garden-ownership",
  };
}

export async function hasOwnershipTxt(siteId: string, domain: string): Promise<boolean> {
  const expected = ownershipTxtValue(siteId, domain);
  try {
    const records = await resolveTxt(`${RECORD_PREFIX}.${domain}`);
    return records.some((chunks) => chunks.join("").trim() === expected);
  } catch {
    return false;
  }
}
