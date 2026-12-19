"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ChannelPreviewBlock } from "@/app/api/channels/[slug]/preview/route";

export interface SiteChannelPickerChannel {
  id: number;
  title: string;
  slug: string;
  length: number;
  counts?: { contents: number };
  updated_at: string;
  visibility?: string;
  owner?: { name?: string; type?: string; slug?: string };
}

interface GroupData {
  id: number;
  slug: string;
  name: string;
  channels: SiteChannelPickerChannel[];
}

/** Matches PREVIEW_COUNT in /api/channels/[slug]/preview. */
const PREVIEW_TILES = 6;
const TILE_SLOTS = Array.from({ length: PREVIEW_TILES }, (_, i) => i);

/** Row layout shared by real rows and skeletons so loading doesn't shift anything. */
const ROW_GRID =
  "grid grid-cols-1 gap-3 px-3 py-3 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-center sm:gap-5";
const TILE_GRID = "grid grid-cols-6 gap-1.5";
const TILE_BASE = "aspect-square overflow-hidden rounded-sm";

function timeAgo(dateStr: string): string {
  const seconds = Math.floor(
    (Date.now() - new Date(dateStr).getTime()) / 1000
  );
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

// ---------------------------------------------------------------------------
// Preview loading: cached per channel for the page's lifetime, fetched only when
// a row scrolls near the viewport, at most MAX_CONCURRENT requests at a time so a
// long channel list doesn't hammer Are.na.

const MAX_CONCURRENT = 4;
const previewCache = new Map<string, ChannelPreviewBlock[]>();
const inFlight = new Map<string, Promise<ChannelPreviewBlock[]>>();
const queue: Array<() => void> = [];
let active = 0;

function runQueued<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      active++;
      task()
        .then(resolve, reject)
        .finally(() => {
          active--;
          queue.shift()?.();
        });
    };
    if (active < MAX_CONCURRENT) start();
    else queue.push(start);
  });
}

function loadPreview(slug: string): Promise<ChannelPreviewBlock[]> {
  const cached = previewCache.get(slug);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(slug);
  if (pending) return pending;

  const p = runQueued(() =>
    fetch(`/api/channels/${encodeURIComponent(slug)}/preview`)
      .then((r) => (r.ok ? r.json() : { blocks: [] }))
      .then((d: { blocks?: ChannelPreviewBlock[] }) => d.blocks ?? [])
      .catch(() => [] as ChannelPreviewBlock[])
  ).then((blocks) => {
    previewCache.set(slug, blocks);
    inFlight.delete(slug);
    return blocks;
  });
  inFlight.set(slug, p);
  return p;
}

function useChannelPreview(slug: string) {
  const ref = useRef<HTMLButtonElement>(null);
  const [blocks, setBlocks] = useState<ChannelPreviewBlock[] | null>(
    () => previewCache.get(slug) ?? null
  );

  useEffect(() => {
    if (previewCache.has(slug)) {
      setBlocks(previewCache.get(slug)!);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        loadPreview(slug).then((b) => {
          if (!cancelled) setBlocks(b);
        });
      },
      { rootMargin: "300px 0px" }
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [slug]);

  return { ref, blocks };
}

// ---------------------------------------------------------------------------

function attachmentLabel(block: ChannelPreviewBlock): string {
  if (block.type === "attachment") return "File";
  if (block.type === "media") return "Media";
  if (block.type === "link") return "Link";
  return "Block";
}

function PreviewTile({ block }: { block: ChannelPreviewBlock | undefined }) {
  if (!block) {
    return (
      <div
        className={`${TILE_BASE} border border-dashed border-neutral-100 dark:border-neutral-800/70`}
      />
    );
  }

  if (block.thumb) {
    return (
      <div className={`${TILE_BASE} bg-neutral-100 dark:bg-neutral-800`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={block.thumb}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (block.type === "text" && block.text) {
    return (
      <div
        className={`${TILE_BASE} border border-neutral-100 bg-white p-1.5 dark:border-neutral-800 dark:bg-neutral-900`}
      >
        <p className="line-clamp-6 text-[9px] leading-[1.35] text-neutral-500 dark:text-neutral-400">
          {block.text}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`${TILE_BASE} flex flex-col justify-between border border-neutral-100 bg-neutral-50 p-1.5 dark:border-neutral-800 dark:bg-neutral-900`}
    >
      <span className="text-[9px] uppercase tracking-wide text-neutral-400 dark:text-neutral-500">
        {attachmentLabel(block)}
      </span>
      {block.title && (
        <span className="line-clamp-3 text-[9px] leading-[1.35] text-neutral-500 dark:text-neutral-400">
          {block.title}
        </span>
      )}
    </div>
  );
}

function TileSkeletons() {
  return (
    <div className={TILE_GRID} aria-hidden>
      {TILE_SLOTS.map((i) => (
        <div
          key={i}
          className={`${TILE_BASE} animate-pulse bg-neutral-100 dark:bg-neutral-800/80`}
        />
      ))}
    </div>
  );
}

function ChannelSkeleton() {
  return (
    <div className={`${ROW_GRID} border-b border-neutral-100 dark:border-neutral-800`}>
      <div className="animate-pulse">
        <div className="mb-1.5 h-3.5 w-40 max-w-full rounded bg-neutral-100 dark:bg-neutral-800" />
        <div className="h-3 w-28 rounded bg-neutral-50 dark:bg-neutral-900" />
      </div>
      <TileSkeletons />
    </div>
  );
}

const BADGE = "text-[10px] px-1 py-0.5 rounded shrink-0";

function ChannelRow({
  channel: ch,
  busy,
  hasSite,
  onSelect,
}: {
  channel: SiteChannelPickerChannel;
  busy: boolean;
  hasSite: boolean;
  onSelect: (channel: SiteChannelPickerChannel) => void;
}) {
  const { ref, blocks } = useChannelPreview(ch.slug);
  const blockCount = ch.counts?.contents || ch.length || 0;

  return (
    <button
      ref={ref}
      type="button"
      disabled={busy}
      onClick={() => onSelect(ch)}
      className={`${ROW_GRID} w-full border-b border-neutral-100 text-left transition-colors hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-800 dark:hover:bg-neutral-800/80`}
    >
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-sm font-medium">{ch.title}</span>
          {ch.visibility === "closed" && (
            <span className={`${BADGE} bg-neutral-100 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500`}>
              Closed
            </span>
          )}
          {ch.visibility === "private" && (
            <span className={`${BADGE} bg-neutral-100 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500`}>
              Private
            </span>
          )}
          {ch.owner?.type === "Group" && (
            <span className={`${BADGE} max-w-full truncate bg-blue-50 text-blue-400`}>
              {ch.owner.name}
            </span>
          )}
          {hasSite && (
            <span className={`${BADGE} border border-amber-200 bg-amber-50 text-amber-500`}>
              Has site
            </span>
          )}
        </div>
        <span className="text-xs text-neutral-400 dark:text-neutral-500">
          {blockCount} {blockCount === 1 ? "block" : "blocks"} &middot;{" "}
          {timeAgo(ch.updated_at)}
        </span>
      </div>

      {blocks === null ? (
        <TileSkeletons />
      ) : (
        <div className={TILE_GRID} aria-hidden>
          {TILE_SLOTS.map((i) => (
            <PreviewTile key={blocks[i]?.id ?? `empty-${i}`} block={blocks[i]} />
          ))}
        </div>
      )}
    </button>
  );
}

/**
 * Full-page Are.na channel list (same UI as step 1 of /site/new).
 */
export function SiteChannelPicker({
  onSelect,
  cancelHref,
  heading = "Choose a channel",
  highlightChannelSlugs,
  busy = false,
  embedded = false,
}: {
  onSelect: (channel: SiteChannelPickerChannel) => void;
  cancelHref: string;
  heading?: string;
  /** When set, channels whose slug is in the set show a “Has site” badge (new-site flow). */
  highlightChannelSlugs?: Set<string>;
  busy?: boolean;
  /** Use inside a parent `main` (e.g. admin) — drops outer `min-h-screen` / `main` semantics. */
  embedded?: boolean;
}) {
  const [ownChannels, setOwnChannels] = useState<SiteChannelPickerChannel[]>([]);
  const [followingChannels, setFollowingChannels] = useState<
    SiteChannelPickerChannel[]
  >([]);
  const [groups, setGroups] = useState<GroupData[]>([]);
  const [loadingOwn, setLoadingOwn] = useState(true);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [loadingFollowing, setLoadingFollowing] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const loading = loadingOwn && ownChannels.length === 0;
  const stillLoading = loadingOwn || loadingGroups || loadingFollowing;

  useEffect(() => {
    fetch("/api/channels?source=own")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        const sorted = (data || []).sort(
          (a: SiteChannelPickerChannel, b: SiteChannelPickerChannel) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        );
        setOwnChannels(sorted);
      })
      .finally(() => setLoadingOwn(false));

    fetch("/api/channels?source=groups")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setGroups(data || []))
      .finally(() => setLoadingGroups(false));

    fetch("/api/channels?source=following")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setFollowingChannels(data || []))
      .finally(() => setLoadingFollowing(false));
  }, []);

  const channels = useMemo(() => {
    if (filter === "own") return ownChannels;
    if (filter === "following") return followingChannels;
    const group = groups.find((g) => g.slug === filter);
    if (group) return group.channels;
    const all = [...ownChannels, ...groups.flatMap((g) => g.channels)];
    const seen = new Set<number>();
    return all
      .filter((ch) => {
        if (seen.has(ch.id)) return false;
        seen.add(ch.id);
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );
  }, [ownChannels, followingChannels, groups, filter]);

  const filtered = useMemo(() => {
    if (!search.trim()) return channels;
    const q = search.toLowerCase();
    return channels.filter(
      (ch) =>
        (ch.title || "").toLowerCase().includes(q) ||
        (ch.slug || "").toLowerCase().includes(q)
    );
  }, [channels, search]);

  const rootClass = embedded
    ? "flex flex-1 flex-col min-h-0 px-4 pb-8 max-w-4xl mx-auto w-full min-w-0"
    : "min-h-screen flex flex-col px-4 py-8 max-w-4xl mx-auto w-full min-w-0";

  return (
    <div className={rootClass}>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-lg font-medium">{heading}</h1>
        <Link
          href={cancelHref}
          className="text-sm text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 dark:text-neutral-500"
        >
          Cancel
        </Link>
      </div>

      <div className="flex items-center border border-neutral-200 rounded mb-4 focus-within:border-neutral-400 transition-colors dark:focus-within:border-neutral-500 dark:border-neutral-700">
        {/* Fixed width: a native select sizes to its longest option, so it used to
            grow when group names loaded in. Long names truncate instead. */}
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filter channels"
          className="w-32 shrink-0 truncate self-stretch px-2 py-2 text-sm text-neutral-600 bg-neutral-50 border-r border-neutral-200 rounded-l outline-none dark:border-neutral-700 dark:text-neutral-400 dark:bg-neutral-900 sm:w-40"
        >
          <option value="all">All</option>
          <option value="own">Mine</option>
          <option value="following">Following</option>
          {groups.map((g) => (
            <option key={g.slug} value={g.slug}>
              {g.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search your channels..."
          aria-label="Search channels"
          autoFocus
          className="min-w-0 flex-1 px-3 py-2 text-sm outline-none bg-transparent"
        />
      </div>

      {loading ? (
        <div className="-mx-4 px-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <ChannelSkeleton key={i} />
          ))}
        </div>
      ) : filtered.length === 0 && !stillLoading ? (
        <p className="text-sm text-neutral-400 py-8 text-center dark:text-neutral-500">
          {search ? "No channels match your search." : "No channels found."}
        </p>
      ) : (
        <div className="flex-1 overflow-y-auto -mx-4 px-4">
          {filtered.map((ch) => (
            <ChannelRow
              key={ch.id}
              channel={ch}
              busy={busy}
              hasSite={highlightChannelSlugs?.has(ch.slug) ?? false}
              onSelect={onSelect}
            />
          ))}
          {stillLoading && (
            <div className="py-3 text-center">
              <span className="text-xs text-neutral-400 animate-pulse dark:text-neutral-500">
                Loading more channels...
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
