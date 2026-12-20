const ARENA_API = "https://api.are.na/v3";

/** v3 rich-text field (block/channel description, text block content). v2 used plain strings. */
export interface ArenaMarkdownContent {
  markdown?: string;
  html?: string;
  plain?: string;
}

/**
 * Plain text from a v2 string or v3 MarkdownContent object. Templates print
 * descriptions with `{{description}}`, so passing the object through rendered
 * "[object Object]" on live sites.
 */
export function arenaPlainText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const v = value as ArenaMarkdownContent;
    if (typeof v.plain === "string") return v.plain;
    if (typeof v.markdown === "string") return v.markdown;
  }
  return "";
}

export interface ArenaChannel {
  id: number;
  title: string;
  slug: string;
  description: string | ArenaMarkdownContent | null;
  length: number;
  counts?: { contents: number };
  created_at: string;
  updated_at: string;
  // v2 used "user", v3 uses "owner"
  user?: {
    id: number;
    slug: string;
    full_name: string;
    avatar_image: { display: string };
  };
  owner?: {
    id: number;
    slug: string;
    name?: string;
    full_name?: string;
    username?: string;
    avatar?: string;
    avatar_image?: { display: string };
  };
}

export interface ArenaBlock {
  id: number;
  class?: "Image" | "Text" | "Link" | "Media" | "Attachment";
  type?: string; // v3 uses "type" instead of "class"
  title: string;
  description: string | ArenaMarkdownContent | null;
  content: string | Record<string, unknown> | null;
  content_html: string | Record<string, unknown> | null;
  image: {
    original: { url: string };
    large: { url: string };
    square: { url: string };
    display: { url: string };
    width?: number | null;
    height?: number | null;
  } | null;
  source: {
    url: string;
    title: string;
    description: string;
    provider: { name: string };
  } | null;
  embed: {
    url: string;
    html: string;
  } | null;
  attachment: {
    url: string;
    file_name: string;
    file_size: number;
    content_type: string;
  } | null;
  position: number;
  comment_count: number;
  created_at: string;
  updated_at: string;
  /** v3 Image blocks: original dimensions in pixels (when known). */
  width?: number | null;
  height?: number | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Expected client errors — logged at warn, not error (cron may handle gracefully). */
const QUIET_ARENA_HTTP_STATUSES = new Set([401, 403, 404]);

function logArenaHttpFailure(status: number, path: string, body: string): void {
  const line = `Are.na API ${status} ${path}`;
  if (QUIET_ARENA_HTTP_STATUSES.has(status)) {
    console.warn(line);
    return;
  }
  console.error(line, body.slice(0, 400));
}

/** Thrown on non-OK Are.na responses so callers can branch on {@link status}. */
export class ArenaApiError extends Error {
  readonly status: number;

  constructor(status: number, statusText: string, path: string) {
    super(`Are.na API error: ${status} ${statusText}`);
    this.name = "ArenaApiError";
    this.status = status;
  }
}

/** A hung Are.na request must not eat a whole function's time budget (builds run serially). */
const ARENA_REQUEST_TIMEOUT_MS = 15_000;

export class ArenaClient {
  private token: string;
  private lastRequestAt = 0;
  private minInterval = 300; // ms between requests
  private maxRateLimitWaitMs: number;

  /** `maxRateLimitWaitMs`: cap on the 429 back-off (lower it in batch jobs like cron). */
  constructor(token: string, opts: { maxRateLimitWaitMs?: number } = {}) {
    this.token = token;
    this.maxRateLimitWaitMs = opts.maxRateLimitWaitMs ?? 60_000;
  }

  private async fetch<T>(path: string, params?: Record<string, string>): Promise<T> {
    // Enforce minimum interval between requests
    const now = Date.now();
    const elapsed = now - this.lastRequestAt;
    if (elapsed < this.minInterval) {
      await sleep(this.minInterval - elapsed);
    }
    this.lastRequestAt = Date.now();

    const url = new URL(`${ARENA_API}${path}`);
    if (params) {
      Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    }

    let res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(ARENA_REQUEST_TIMEOUT_MS),
    });

    // Are.na returns short-lived 500/502/503/504 during incidents; retry with backoff
    // before failing the whole build.
    for (let attempt = 1; attempt <= 2 && res.status >= 500 && res.status <= 504; attempt++) {
      const waitMs = 1000 * 2 ** attempt; // 2s, 4s
      console.warn(`Are.na ${res.status} on ${path}, retry ${attempt} in ${waitMs}ms`);
      await res.body?.cancel().catch(() => {});
      await sleep(waitMs);
      this.lastRequestAt = Date.now();
      res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${this.token}` },
      });
    }

    // Handle rate limiting — wait and retry once
    if (res.status === 429) {
      const resetHeader = res.headers.get("X-RateLimit-Reset");
      const resetAt = resetHeader ? parseInt(resetHeader, 10) * 1000 : Date.now() + 60000;
      const waitMs = Math.min(Math.max(resetAt - Date.now(), 1000), this.maxRateLimitWaitMs);
      console.warn(`Are.na rate limited on ${path}, waiting ${waitMs}ms`);
      await sleep(waitMs);

      // Retry once
      this.lastRequestAt = Date.now();
      const retryRes = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${this.token}` },
        signal: AbortSignal.timeout(ARENA_REQUEST_TIMEOUT_MS),
      });
      if (!retryRes.ok) {
        const body = await retryRes.text();
        logArenaHttpFailure(retryRes.status, path, body);
        throw new ArenaApiError(retryRes.status, retryRes.statusText, path);
      }
      return retryRes.json() as Promise<T>;
    }

    if (!res.ok) {
      const body = await res.text();
      logArenaHttpFailure(res.status, path, body);
      throw new ArenaApiError(res.status, res.statusText, path);
    }
    return res.json() as Promise<T>;
  }

  async getChannel(slug: string): Promise<ArenaChannel> {
    // v3 may wrap in { data: ... } or return directly
    const res = await this.fetch<ArenaChannel | { data: ArenaChannel }>(`/channels/${slug}`);
    return "data" in res && res.data ? (res as { data: ArenaChannel }).data : res as ArenaChannel;
  }

  async getChannelBlocks(
    slug: string,
    page = 1,
    per = 100,
    /** v3 `ChannelContentSort`; omitted = API default order (what builds rely on). */
    sort?:
      | "position_asc"
      | "position_desc"
      | "created_at_asc"
      | "created_at_desc"
      | "updated_at_asc"
      | "updated_at_desc"
  ): Promise<{ data: ArenaBlock[]; meta: { total_pages: number; has_more_pages: boolean } }> {
    return this.fetch(`/channels/${slug}/contents`, {
      page: String(page),
      per: String(per),
      ...(sort ? { sort } : {}),
    });
  }

  async getAllChannelBlocks(slug: string): Promise<ArenaBlock[]> {
    const PER = 100;
    // Small fan-out keeps big channels fast without tripping Are.na's rate limit
    // (429s are still retried by fetch()).
    const CONCURRENCY = 3;

    const first = await this.getChannelBlocks(slug, 1, PER);
    const blocks: ArenaBlock[] = [...(first.data || [])];
    const totalPages = first.meta?.total_pages;

    if (typeof totalPages === "number" && totalPages > 1) {
      const rest: ArenaBlock[][] = new Array(totalPages - 1);
      for (let start = 2; start <= totalPages; start += CONCURRENCY) {
        const pages = Array.from(
          { length: Math.min(CONCURRENCY, totalPages - start + 1) },
          (_, i) => start + i
        );
        const results = await Promise.all(pages.map((p) => this.getChannelBlocks(slug, p, PER)));
        results.forEach((res, i) => {
          rest[pages[i] - 2] = res.data || [];
        });
      }
      for (const pageBlocks of rest) blocks.push(...pageBlocks);
      return blocks;
    }

    // No page count from the API: walk pages one by one.
    let hasMore = first.meta?.has_more_pages ?? false;
    let page = 2;
    while (hasMore) {
      const res = await this.getChannelBlocks(slug, page, PER);
      blocks.push(...(res.data || []));
      hasMore = res.meta?.has_more_pages ?? false;
      page++;
    }
    return blocks;
  }

  async getMe(): Promise<{ id: number; slug: string; full_name: string; avatar_image: { display: string } }> {
    return this.fetch("/me");
  }

  async searchChannels(query: string): Promise<ArenaChannel[]> {
    try {
      const data = await this.fetch<{ data: ArenaChannel[] }>("/search", {
        q: query,
        type: "Channel",
        per: "20",
      });
      return data.data || [];
    } catch {
      return [];
    }
  }

  async getUserChannels(userId: number): Promise<ArenaChannel[]> {
    const channels: ArenaChannel[] = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const data = await this.fetch<{ data: ArenaChannel[]; meta: { has_more_pages: boolean } }>(`/users/${userId}/contents`, {
        per: "100",
        page: String(page),
        type: "Channel",
        sort: "updated_at_desc",
      });
      channels.push(...(data.data || []));
      hasMore = data.meta?.has_more_pages ?? false;
      page++;
    }

    return channels;
  }

  async getUserGroups(userId: number): Promise<{ id: number; slug: string; name?: string }[]> {
    try {
      const data = await this.fetch<{ data: { id: number; slug: string; name?: string }[] }>(`/users/${userId}/groups`, {
        per: "100",
      });
      return data.data || [];
    } catch {
      return [];
    }
  }

  async getGroupChannels(groupSlug: string): Promise<ArenaChannel[]> {
    try {
      const channels: ArenaChannel[] = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const data = await this.fetch<{ data: ArenaChannel[]; meta: { has_more_pages: boolean } }>(`/groups/${groupSlug}/contents`, {
          per: "100",
          page: String(page),
          type: "Channel",
        });
        channels.push(...(data.data || []));
        hasMore = data.meta?.has_more_pages ?? false;
        page++;
      }

      return channels;
    } catch (e) {
      console.error(`Failed to fetch group channels for ${groupSlug}:`, e);
      return [];
    }
  }

  async getFollowingChannels(userId: number): Promise<ArenaChannel[]> {
    try {
      const channels: ArenaChannel[] = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const data = await this.fetch<{ data: Array<ArenaChannel & { type?: string; base_type?: string }>; meta: { has_more_pages: boolean } }>(`/users/${userId}/following`, {
          per: "100",
          page: String(page),
          type: "Channel",
        });
        // Filter to channels only (following can include users too)
        const ch = (data.data || []).filter(
          (item) => item.base_type === "Channel" || item.type === "Channel"
        );
        channels.push(...ch);
        hasMore = data.meta?.has_more_pages ?? false;
        page++;
      }

      return channels;
    } catch {
      return [];
    }
  }

  async getAllUserChannels(userId: number): Promise<ArenaChannel[]> {
    // Get user's own channels
    const ownChannels = await this.getUserChannels(userId);

    // Get channels from groups/teams
    const groups = await this.getUserGroups(userId);
    const groupChannelArrays = await Promise.all(
      groups.map((g) => this.getGroupChannels(g.slug))
    );

    // Get channels user follows/collaborates on
    const followingChannels = await this.getFollowingChannels(userId);

    // Merge and deduplicate by id
    const allChannels = [...ownChannels, ...groupChannelArrays.flat(), ...followingChannels];
    const seen = new Set<number>();
    return allChannels.filter((ch) => {
      if (seen.has(ch.id)) return false;
      seen.add(ch.id);
      return true;
    });
  }
}
