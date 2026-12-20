import { NextRequest, NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/request-auth";
import { ArenaClient, ArenaApiError } from "@/lib/arena";
import { channelBlocksForTemplate } from "@/lib/build";

/** How many of a channel's newest blocks the channel picker shows. */
const PREVIEW_COUNT = 6;

export interface ChannelPreviewBlock {
  id: number | string;
  type: "image" | "text" | "link" | "media" | "attachment";
  title: string;
  /** Square-ish thumbnail URL, when the block has an image. */
  thumb: string | null;
  /** Short plain-text excerpt for text blocks. */
  text: string | null;
}

function plainExcerpt(html: string | undefined, max = 140): string | null {
  if (!html) return null;
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * GET /api/channels/:slug/preview — the newest blocks of one channel, as shown at
 * the top of the channel on Are.na (`position_desc`), for the channel picker.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const auth = await getRequestAuth(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]+$/.test(slug)) {
    return NextResponse.json({ error: "Invalid channel" }, { status: 400 });
  }

  try {
    const client = new ArenaClient(auth.arenaToken);
    // Ask for a few extra: channelBlocksForTemplate drops reserved `styles.css` blocks.
    const res = await client.getChannelBlocks(slug, 1, PREVIEW_COUNT + 2, "position_desc");
    const blocks: ChannelPreviewBlock[] = channelBlocksForTemplate(res.data || [])
      .slice(0, PREVIEW_COUNT)
      .map((b) => ({
        id: b.id,
        type: b.type,
        title: b.title || b.link?.title || "",
        thumb: b.image?.square || b.image?.display || b.link?.thumbnail || null,
        text: b.type === "text" ? plainExcerpt(b.content) : null,
      }));

    return NextResponse.json(
      { blocks },
      { headers: { "Cache-Control": "private, max-age=300" } }
    );
  } catch (error) {
    const status = error instanceof ArenaApiError ? error.status : 500;
    if (status !== 401 && status !== 403 && status !== 404) {
      console.error(`Failed to fetch channel preview (${slug}):`, error);
    }
    return NextResponse.json({ blocks: [] }, { status: status === 404 ? 404 : 200 });
  }
}
