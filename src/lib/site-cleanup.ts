import fs from "fs/promises";
import path from "path";
import { del, list } from "@vercel/blob";
import Stripe from "stripe";
import { removeDomainFromVercel } from "@/lib/vercel";
import { purgeSiteCache } from "@/lib/site-cache";

/** Same prefix build.ts writes to: users/<arenaUsername>/sites/<subdomain>/ */
function siteBlobPrefix(arenaUsername: string, subdomain: string): string {
  return `users/${arenaUsername}/sites/${subdomain}/`;
}

/** Delete every blob (HTML + mirrored assets) for a site. Best-effort; logs failures. */
export async function deleteSiteBlobs(arenaUsername: string, subdomain: string): Promise<void> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return;
  const prefix = siteBlobPrefix(arenaUsername, subdomain);
  let cursor: string | undefined;
  try {
    do {
      const page = await list({ prefix, cursor, limit: 1000, token });
      if (page.blobs.length) {
        await del(
          page.blobs.map((b) => b.url),
          { token }
        );
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch (err) {
    console.error(`[site-cleanup] blob delete failed prefix=${prefix}`, err);
  }
}

/** Local dev output in generated/<subdomain>; path-checked so a bad value can't escape. */
async function deleteLocalGenerated(subdomain: string): Promise<void> {
  const root = path.join(process.cwd(), "generated");
  const dir = path.join(root, subdomain);
  if (!dir.startsWith(root + path.sep) || dir === root) return;
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

/** Everything outside the DB row that a site owns: custom domain on Vercel, blobs, local files. */
export async function cleanupSiteResources(site: {
  subdomain: string;
  customDomain: string | null;
  arenaUsername: string;
}): Promise<void> {
  if (site.customDomain) {
    await removeDomainFromVercel(site.customDomain).catch((err) => {
      console.error(`[site-cleanup] domain remove failed domain=${site.customDomain}`, err);
    });
  }
  await deleteSiteBlobs(site.arenaUsername, site.subdomain);
  await deleteLocalGenerated(site.subdomain);
  await purgeSiteCache(site.subdomain, { hard: true });
}

/** Cancel a Stripe subscription immediately (account deletion). No-op if Stripe isn't configured. */
export async function cancelStripeSubscription(subscriptionId: string | null | undefined): Promise<void> {
  if (!subscriptionId || !process.env.STRIPE_SECRET_KEY) return;
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    await stripe.subscriptions.cancel(subscriptionId);
  } catch (err) {
    // Already canceled / missing is fine; anything else is logged for manual follow-up.
    console.error(`[site-cleanup] stripe cancel failed sub=${subscriptionId}`, err);
  }
}
