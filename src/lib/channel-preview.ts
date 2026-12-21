import { ArenaClient } from "@/lib/arena";
import { arenaChannelToSiteDataChannel, channelBlocksForTemplate } from "@/lib/build-core";

/** Blocks loaded when previewing a channel before a site exists (one Are.na page). */
export const CHANNEL_PREVIEW_BLOCKS = 100;
const CHANNEL_PREVIEW_TTL_MS = 2 * 60_000;
export const CHANNEL_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

export type ChannelPreviewData = {
  channel: Awaited<ReturnType<ArenaClient["getChannel"]>>;
  blocks: Awaited<ReturnType<ArenaClient["getAllChannelBlocks"]>>;
};

/**
 * Short per-instance cache so re-rendering the preview (every theme tweak in New site) and
 * the AI theme request don't each hit Are.na again. Keyed by user, so one user's channel
 * data never serves another.
 */
const cache = new Map<string, { at: number; data: Promise<ChannelPreviewData> }>();

/** The signed-in user's channel (first page of blocks), fetched with their own Are.na token. */
export function getOwnChannelPreview(
  userId: string,
  arenaToken: string,
  slug: string
): Promise<ChannelPreviewData> {
  const key = `${userId}:${slug}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CHANNEL_PREVIEW_TTL_MS) return hit.data;

  // Cache the in-flight promise too, so several previews loading at once share one fetch.
  const client = new ArenaClient(arenaToken, { maxRateLimitWaitMs: 5_000 });
  const data = Promise.all([
    client.getChannel(slug),
    client.getChannelBlocks(slug, 1, CHANNEL_PREVIEW_BLOCKS),
  ]).then(([channel, page]) => ({ channel, blocks: page.data || [] }));
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), data });
  // Don't keep failures around: the next request should retry.
  data.catch(() => {
    if (cache.get(key)?.data === data) cache.delete(key);
  });
  return data;
}

/**
 * Plain-text description of a channel's content for the AI theme prompt: what kinds of
 * blocks it has and a sample of titles, so the design can suit the material.
 */
export function summarizeChannelForTheme(data: ChannelPreviewData): string {
  const channel = arenaChannelToSiteDataChannel(data.channel);
  const blocks = channelBlocksForTemplate(data.blocks);
  const counts = new Map<string, number>();
  for (const b of blocks) counts.set(b.type, (counts.get(b.type) ?? 0) + 1);

  const images = blocks.filter((b) => b.image?.width && b.image?.height);
  let orientation = "";
  if (images.length) {
    const wide = images.filter((b) => b.image!.width! > b.image!.height! * 1.1).length;
    const tall = images.filter((b) => b.image!.height! > b.image!.width! * 1.1).length;
    orientation = ` Image shapes: ${wide} landscape, ${tall} portrait, ${images.length - wide - tall} roughly square.`;
  }
  const textLengths = blocks
    .filter((b) => b.type === "text" && b.content)
    .map((b) => b.content!.replace(/<[^>]+>/g, "").length);
  const avgText = textLengths.length
    ? ` Text blocks average about ${Math.round(textLengths.reduce((a, n) => a + n, 0) / textLengths.length)} characters.`
    : "";

  const titles = blocks
    .map((b) => b.title?.trim())
    .filter(Boolean)
    .slice(0, 15)
    .map((t) => `- ${t!.slice(0, 80)}`);

  const mix = [...counts.entries()].map(([type, n]) => `${n} ${type}`).join(", ") || "no blocks";
  return [
    `Channel "${channel.title.slice(0, 120)}"${channel.description ? `: ${channel.description.slice(0, 400)}` : ""}`,
    `Content (first ${blocks.length} blocks): ${mix}.${orientation}${avgText}`,
    titles.length ? `Sample block titles:\n${titles.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
