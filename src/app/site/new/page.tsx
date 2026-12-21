"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Download, RotateCcw, Upload } from "lucide-react";
import { track } from "@/lib/track";
import { SitePreviewColumn } from "@/components/site-preview-column";
import {
  SiteChannelPicker,
  type SiteChannelPickerChannel,
} from "@/components/site-channel-picker";
import type { ThemeColors, ThemeFonts } from "@/lib/theme-css-tokens";

const CUSTOM_TEMPLATE_ID = "custom";

/** Shown first on the start screen; everything else sits behind "All templates". */
const STARTER_TEMPLATE_IDS = [
  "blog",
  "feed",
  "gallery",
  "photography",
  "timeline",
  "portfolio",
];

const PROMPT_IDEAS = [
  "A quiet reading room for my research notes",
  "Bold photo portfolio, black background",
  "Warm, playful zine with big type",
];

type AiTheme = {
  colors: ThemeColors;
  fonts: ThemeFonts;
  customCss: string | null;
  notes: string | null;
};

interface TemplateMeta {
  name: string;
  description: string;
  id: string;
  /** Retired templates are never offered for new sites. */
  hidden?: boolean;
}

type ChatMessage =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; theme: AiTheme }
  | { id: number; role: "error"; text: string };

/** Start = prompt + starters. Build = chat/settings column + live preview. */
type Stage = "start" | "build";

export default function NewSitePage() {
  const router = useRouter();
  const [accountLoaded, setAccountLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const [templates, setTemplates] = useState<TemplateMeta[]>([]);
  const [selectedChannel, setSelectedChannel] =
    useState<SiteChannelPickerChannel | null>(null);
  const [existingSlugs, setExistingSlugs] = useState<Set<string>>(new Set());

  const [stage, setStage] = useState<Stage>("start");
  const [templateId, setTemplateId] = useState("blog");
  const [showAllTemplates, setShowAllTemplates] = useState(false);
  const [subdomain, setSubdomain] = useState("");

  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [theme, setTheme] = useState<AiTheme | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageId = useRef(0);
  const threadEndRef = useRef<HTMLDivElement>(null);

  const [previewRev, setPreviewRev] = useState(0);
  const [themedPreviewUrl, setThemedPreviewUrl] = useState<string | null>(null);
  const themedPreviewUrlRef = useRef<string | null>(null);

  const [aiAvailable, setAiAvailable] = useState(false);
  /** Today's AI usage; null = unlimited (admins) or unknown. */
  const [aiUsage, setAiUsage] = useState<{ used: number; limit: number } | null>(null);

  useEffect(() => {
    fetch("/api/ai-site-theme")
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: { available?: boolean; usage?: { used: number; limit: number } | null }) => {
        setAiAvailable(Boolean(data.available));
        setAiUsage(data.usage ?? null);
      })
      .catch(() => {})
      .finally(() => setAccountLoaded(true));
  }, []);

  useEffect(() => {
    fetch("/api/sites")
      .then((r) => (r.ok ? r.json() : []))
      .then((sites: { channelSlug: string }[]) => {
        setExistingSlugs(new Set(sites.map((s) => s.channelSlug)));
      });
  }, []);

  useEffect(() => {
    fetch("/api/templates")
      .then((r) => r.json())
      .then((data: TemplateMeta[]) => {
        const pickable = (Array.isArray(data) ? data : []).filter(
          (t) => !t.hidden && t.id !== CUSTOM_TEMPLATE_ID
        );
        setTemplates(pickable);
        // "Use this template" on /templates/[slug] links here with ?template=<slug>.
        const wanted = new URLSearchParams(window.location.search).get("template");
        if (wanted && pickable.some((t) => t.id === wanted)) {
          setTemplateId(wanted);
          setStage("build");
          track("new-site-template-picked", { template: wanted, from: "template-page" });
        }
      });
  }, []);

  const starterTemplates = useMemo(() => {
    const byId = new Map(templates.map((t) => [t.id, t]));
    const starters = STARTER_TEMPLATE_IDS.map((id) => byId.get(id)).filter(
      (t): t is TemplateMeta => Boolean(t)
    );
    return starters.length > 0 ? starters : templates.slice(0, 6);
  }, [templates]);

  const visibleTemplates = showAllTemplates ? templates : starterTemplates;

  const templateName =
    templateId === CUSTOM_TEMPLATE_ID
      ? "Custom"
      : (templates.find((t) => t.id === templateId)?.name ?? templateId);

  // Plain template preview (no theme) is a cacheable GET; a themed preview is
  // a POST rendered into a blob URL.
  const plainPreviewUrl = useMemo(() => {
    if (stage !== "build" || theme) return null;
    const params = new URLSearchParams({
      template: templateId,
      rev: String(previewRev),
    });
    // Preview with the channel the site will be built from, not the example content.
    if (selectedChannel) params.set("channel", selectedChannel.slug);
    return `/api/templates/preview?${params.toString()}`;
  }, [stage, theme, templateId, previewRev, selectedChannel]);

  useEffect(() => {
    if (stage !== "build" || !theme) {
      if (themedPreviewUrlRef.current) {
        URL.revokeObjectURL(themedPreviewUrlRef.current);
        themedPreviewUrlRef.current = null;
      }
      setThemedPreviewUrl(null);
      return;
    }

    let cancelled = false;
    (async () => {
      const res = await fetch("/api/templates/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          template: templateId,
          bg: theme.colors.background,
          text: theme.colors.text,
          accent: theme.colors.accent,
          border: theme.colors.border,
          headingFont: theme.fonts.heading,
          bodyFont: theme.fonts.body,
          ...(theme.customCss ? { customCss: theme.customCss } : {}),
          ...(selectedChannel ? { channelSlug: selectedChannel.slug } : {}),
        }),
      });
      if (!res.ok || cancelled) return;
      const nextUrl = URL.createObjectURL(await res.blob());
      if (cancelled) {
        URL.revokeObjectURL(nextUrl);
        return;
      }
      if (themedPreviewUrlRef.current) {
        URL.revokeObjectURL(themedPreviewUrlRef.current);
      }
      themedPreviewUrlRef.current = nextUrl;
      setThemedPreviewUrl(nextUrl);
    })();

    return () => {
      cancelled = true;
    };
  }, [stage, theme, templateId, previewRev, selectedChannel]);

  useEffect(() => {
    return () => {
      if (themedPreviewUrlRef.current) {
        URL.revokeObjectURL(themedPreviewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages, aiLoading]);

  const previewUrl = theme ? themedPreviewUrl : plainPreviewUrl;

  const draftSite = useMemo(
    () => ({
      subdomain: subdomain.trim() || "your-subdomain",
      channelTitle: selectedChannel?.title ?? "Channel",
      lastBuiltAt: null as string | null,
    }),
    [subdomain, selectedChannel?.title]
  );

  function nextId() {
    messageId.current += 1;
    return messageId.current;
  }

  function handleChannelSelect(channel: SiteChannelPickerChannel) {
    setSelectedChannel(channel);
    track("channel-selected", { channel: channel.slug, blocks: channel.length });
    setSubdomain((s) => s || channel.slug);
  }

  function pickTemplate(id: string) {
    setTemplateId(id);
    setStage("build");
    track("new-site-template-picked", { template: id });
  }

  function startOver() {
    setStage("start");
    setMessages([]);
    setTheme(null);
    setDraft("");
    setError("");
    setImportError("");
  }

  async function importThemeFile(file: File) {
    setImporting(true);
    setImportError("");
    try {
      const text = await file.text();
      const res = await fetch("/api/theme-file/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ text, filename: file.name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          typeof data.error === "string" ? data.error : "Couldn't read that theme file.";
        if (stage === "start") setImportError(msg);
        else setMessages((m) => [...m, { id: nextId(), role: "error", text: msg }]);
        return;
      }
      const next: AiTheme = {
        colors: data.colors,
        fonts: data.fonts,
        customCss: data.customCss ?? null,
        notes: data.notes ?? `Imported from ${file.name}.`,
      };
      if (typeof data.template === "string") setTemplateId(data.template);
      else if (stage === "start") setTemplateId(CUSTOM_TEMPLATE_ID);
      setStage("build");
      setTheme(next);
      setMessages((m) => [
        ...m,
        { id: nextId(), role: "user", text: `Uploaded ${file.name}` },
        { id: nextId(), role: "assistant", theme: next },
      ]);
      track("theme-file-imported", { ext: file.name.split(".").pop() ?? "" });
    } catch {
      setImportError("Couldn't read that file.");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function downloadThemeFile() {
    const res = await fetch("/api/theme-file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ template: templateId, theme }),
    });
    if (!res.ok) return;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `tiny-garden-theme-${templateId}.md`;
    a.click();
    URL.revokeObjectURL(url);
    track("theme-file-downloaded", { template: templateId });
  }

  const themeFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".md,.markdown,.json,.css,text/markdown,application/json,text/css"
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void importThemeFile(f);
      }}
    />
  );

  async function sendPrompt(rawText: string) {
    const text = rawText.trim();
    if (!text || aiLoading || !aiAvailable) return;

    // A prompt from the start screen means "make me something custom".
    const template = stage === "start" ? CUSTOM_TEMPLATE_ID : templateId;
    const history = messages
      .filter((m): m is Extract<ChatMessage, { role: "user" }> => m.role === "user")
      .map((m) => m.text);

    if (stage === "start") {
      setTemplateId(CUSTOM_TEMPLATE_ID);
      setStage("build");
    }
    setDraft("");
    setMessages((m) => [...m, { id: nextId(), role: "user", text }]);
    setAiLoading(true);

    try {
      const res = await fetch("/api/ai-site-theme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          prompt: text,
          template,
          ...(theme ? { current: theme, history } : {}),
          ...(selectedChannel ? { channelSlug: selectedChannel.slug } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data && typeof data === "object" && "usage" in data) {
        setAiUsage(data.usage ?? null);
      }
      if (!res.ok) {
        setMessages((m) => [
          ...m,
          {
            id: nextId(),
            role: "error",
            text:
              typeof data.error === "string"
                ? data.error
                : "Couldn't generate a theme. Try again.",
          },
        ]);
        return;
      }
      const next: AiTheme = {
        colors: data.colors,
        fonts: data.fonts,
        customCss: data.customCss ?? null,
        notes: data.notes ?? null,
      };
      setTheme(next);
      setMessages((m) => [...m, { id: nextId(), role: "assistant", theme: next }]);
      track("ai-theme-suggested", { template, turn: history.length + 1 });
    } catch {
      setMessages((m) => [
        ...m,
        { id: nextId(), role: "error", text: "Network error. Try again." },
      ]);
    } finally {
      setAiLoading(false);
    }
  }

  async function handleCreate() {
    if (!selectedChannel) return;
    setCreating(true);
    setError("");

    const payload: Record<string, unknown> = {
      channelSlug: selectedChannel.slug,
      channelTitle: selectedChannel.title,
      template: templateId,
      subdomain: subdomain.toLowerCase().replace(/[^a-z0-9-]/g, ""),
    };
    if (theme) {
      payload.initialTheme = {
        colors: theme.colors,
        fonts: theme.fonts,
        ...(theme.customCss ? { customCss: theme.customCss } : {}),
      };
    }

    const res = await fetch("/api/sites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const site = await res.json();
      track("site-created", {
        template: templateId,
        channel: selectedChannel.slug,
        subdomain,
        aiTheme: theme ? 1 : 0,
      });
      router.push(`/sites?building=${encodeURIComponent(site.id)}`);
    } else {
      const data = await res.json().catch(() => ({}));
      track("site-create-error", { error: data.error || "unknown" });
      setError(data.error || "Failed to create site");
      setCreating(false);
    }
  }

  if (!selectedChannel) {
    return (
      <main className="min-h-0 w-full min-w-0 flex-1">
        <SiteChannelPicker
          heading="Choose a channel"
          cancelHref="/sites"
          highlightChannelSlugs={existingSlugs}
          onSelect={handleChannelSelect}
        />
      </main>
    );
  }

  const channelLine = (
    <p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">
      From{" "}
      <span className="text-neutral-600 dark:text-neutral-300">
        {selectedChannel.title}
      </span>
      {" · "}
      <button
        type="button"
        onClick={() => {
          setSelectedChannel(null);
          startOver();
        }}
        className="underline decoration-neutral-300 underline-offset-2 hover:text-neutral-700 dark:decoration-neutral-600 dark:hover:text-neutral-200"
      >
        change channel
      </button>
    </p>
  );

  /* ---------------------------------------------------------------- start */

  if (stage === "start") {
    return (
      <main className="w-full min-w-0 flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto w-full max-w-3xl">
          <h1 className="text-2xl font-medium tracking-tight text-neutral-950 dark:text-neutral-50">
            {aiAvailable ? "What should this site feel like?" : "Pick a starting point"}
          </h1>
          {channelLine}

          {!accountLoaded ? (
            <div className="mt-8 h-[132px] animate-pulse rounded-xl bg-neutral-100 dark:bg-neutral-900" />
          ) : aiAvailable ? (
            <div className="mt-8">
              <Composer
                value={draft}
                onChange={setDraft}
                onSubmit={() => sendPrompt(draft)}
                disabled={aiLoading}
                placeholder="Describe the site you want: mood, colors, type, layout…"
                rows={3}
                autoFocus
              />
              <AiUsageNote usage={aiUsage} className="mt-2" />
              <div className="mt-3 flex flex-wrap gap-2">
                {PROMPT_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => sendPrompt(idea)}
                    className="rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-500 transition-colors hover:border-neutral-400 hover:text-neutral-800 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-500 dark:hover:text-neutral-100"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-neutral-400 dark:text-neutral-500">
            {themeFileInput}
            <span>Already have a theme?</span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="underline decoration-neutral-300 underline-offset-2 hover:text-neutral-700 disabled:opacity-50 dark:decoration-neutral-600 dark:hover:text-neutral-200"
            >
              {importing ? "Reading…" : "Upload a theme file"}
            </button>
            <span>or</span>
            <a
              href={`/api/theme-file?template=${encodeURIComponent(CUSTOM_TEMPLATE_ID)}`}
              onClick={() => track("theme-file-downloaded", { template: CUSTOM_TEMPLATE_ID, from: "start" })}
              className="underline decoration-neutral-300 underline-offset-2 hover:text-neutral-700 dark:decoration-neutral-600 dark:hover:text-neutral-200"
            >
              get the theme guide
            </a>
            <span>for you or your agent to build from.</span>
            {importError ? <span className="w-full text-red-500">{importError}</span> : null}
          </div>

          <section className={aiAvailable ? "mt-14" : "mt-8"}>
            <div className="mb-3 flex items-baseline justify-between gap-4">
              <h2 className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                {aiAvailable ? "Or start from a template" : "Templates"}
              </h2>
              {templates.length > starterTemplates.length ? (
                <button
                  type="button"
                  onClick={() => setShowAllTemplates((v) => !v)}
                  className="text-xs text-neutral-400 transition-colors hover:text-neutral-800 dark:text-neutral-500 dark:hover:text-neutral-200"
                >
                  {showAllTemplates
                    ? "Fewer templates"
                    : `All templates (${templates.length})`}
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {visibleTemplates.map((t) => (
                <TemplateCard
                  key={t.id}
                  template={t}
                  channelSlug={selectedChannel.slug}
                  onSelect={pickTemplate}
                />
              ))}
            </div>
          </section>
        </div>
      </main>
    );
  }

  /* ---------------------------------------------------------------- build */

  const subdomainValid = subdomain.trim().length > 0;

  return (
    <main className="flex w-full min-w-0 flex-1 flex-col px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-medium text-neutral-950 dark:text-neutral-50">
            New site
          </h1>
          {channelLine}
        </div>
        <button
          type="button"
          onClick={startOver}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
        >
          <RotateCcw className="size-3.5" aria-hidden />
          Start over
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-6 md:h-[calc(100dvh-11rem)] md:min-h-[520px] md:flex-row">
        {/* Left: conversation + settings */}
        <section className="flex min-h-[420px] w-full min-w-0 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white md:min-h-0 md:w-[400px] md:shrink-0 lg:w-[440px] dark:border-neutral-800 dark:bg-neutral-950">
          <div className="flex items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                Template
              </p>
              <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                {templateName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {theme ? <Swatches theme={theme} /> : null}
              {themeFileInput}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={importing || aiLoading}
                title="Upload a theme file (.md, .json or .css)"
                aria-label="Upload a theme file"
                className="rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-50 dark:text-neutral-500 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
              >
                <Upload className="size-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => void downloadThemeFile()}
                title="Download this theme as a Markdown file you or an agent can edit"
                aria-label="Download theme file"
                className="rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-500 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
              >
                <Download className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.length === 0 ? (
              <p className="text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                {aiAvailable
                  ? `This is ${templateName} with sample content. Describe any changes, like colors, type or mood, and the preview will update.`
                  : `This is ${templateName} with sample content. Your channel replaces it after the first build. Pick a subdomain below to publish.`}
              </p>
            ) : null}
            {messages.map((m) => (
              <ChatBubble key={m.id} message={m} />
            ))}
            {aiLoading ? (
              <p className="flex items-center gap-2 text-sm text-neutral-400 dark:text-neutral-500">
                <span className="inline-block size-1.5 animate-pulse rounded-full bg-current" />
                Designing…
              </p>
            ) : null}
            <div ref={threadEndRef} />
          </div>

          {aiAvailable ? (
            <div className="px-3 pb-3">
              <Composer
                value={draft}
                onChange={setDraft}
                onSubmit={() => sendPrompt(draft)}
                disabled={aiLoading}
                placeholder={
                  theme ? "Ask for changes…" : `Restyle ${templateName}…`
                }
                rows={2}
              />
              <AiUsageNote usage={aiUsage} className="mt-1.5 px-1" />
            </div>
          ) : null}

          <div className="space-y-3 border-t border-neutral-100 px-4 py-4 dark:border-neutral-800">
            <label className="block">
              <span className="sr-only">Subdomain</span>
              <span className="flex items-center rounded-md border border-neutral-200 text-sm transition-colors focus-within:border-neutral-400 dark:border-neutral-700 dark:focus-within:border-neutral-500">
                <input
                  type="text"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 outline-none"
                  placeholder="my-site"
                />
                <span className="shrink-0 pr-3 text-neutral-400 dark:text-neutral-500">
                  .tiny.garden
                </span>
              </span>
            </label>
            {error ? <p className="text-sm text-red-500">{error}</p> : null}
            <button
              type="button"
              onClick={handleCreate}
              disabled={creating || aiLoading || !subdomainValid}
              className="w-full rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-white"
            >
              {creating ? "Creating…" : "Create & publish"}
            </button>
          </div>
        </section>

        {/* Right: live preview */}
        <div className="hidden min-h-0 min-w-0 flex-1 flex-col md:flex">
          <SitePreviewColumn
            site={draftSite}
            iconSvg={null}
            iconLoading={false}
            previewUrl={previewUrl}
            onPreviewRefresh={() => setPreviewRev((n) => n + 1)}
            showPollinator={false}
            iconGrowCycle={0}
            iconVersion={0}
            iconSproutPulse={false}
            columnClassName="flex w-full min-w-0 min-h-0 flex-1 flex-col gap-3"
            dashboardPreview
            previewCardDescription="Sample content until publish. Your Are.na channel replaces it after the first build."
          />
        </div>
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ parts */

function AiUsageNote({
  usage,
  className,
}: {
  usage: { used: number; limit: number } | null;
  className?: string;
}) {
  if (!usage) return null;
  const left = Math.max(0, usage.limit - usage.used);
  return (
    <p className={`text-[11px] text-neutral-400 dark:text-neutral-500 ${className ?? ""}`}>
      {left === 0
        ? "No AI designs left today"
        : `${left} of ${usage.limit} AI designs left today`}
    </p>
  );
}

function Composer({
  value,
  onChange,
  onSubmit,
  disabled,
  placeholder,
  rows,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  placeholder: string;
  rows: number;
  autoFocus?: boolean;
}) {
  const canSend = !disabled && value.trim().length > 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit();
      }}
      className="relative rounded-xl border border-neutral-200 bg-white shadow-sm transition-colors focus-within:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-900 dark:focus-within:border-neutral-500"
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) onSubmit();
          }
        }}
        rows={rows}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        className="block w-full resize-none bg-transparent px-4 py-3 pr-14 text-sm leading-relaxed outline-none placeholder:text-neutral-400 dark:placeholder:text-neutral-500"
      />
      <button
        type="submit"
        disabled={!canSend}
        aria-label="Send"
        className="absolute bottom-2.5 right-2.5 inline-flex size-8 items-center justify-center rounded-lg bg-neutral-900 text-white transition-opacity hover:bg-neutral-800 disabled:opacity-25 dark:bg-neutral-100 dark:text-neutral-950"
      >
        <ArrowUp className="size-4" aria-hidden />
      </button>
    </form>
  );
}

function TemplateCard({
  template,
  channelSlug,
  onSelect,
}: {
  template: TemplateMeta;
  /** Render the thumbnail with this channel's blocks instead of the example content. */
  channelSlug?: string;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(template.id)}
      className="group overflow-hidden rounded-lg border border-neutral-200 text-left transition-colors hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600"
    >
      {/* Template rendered at desktop width (400%) and scaled to 25%. */}
      <div className="relative aspect-[16/10] overflow-hidden border-b border-neutral-100 bg-white dark:border-neutral-800">
        <iframe
          src={`/api/templates/preview?template=${encodeURIComponent(template.id)}${
            channelSlug ? `&channel=${encodeURIComponent(channelSlug)}` : ""
          }`}
          title=""
          aria-hidden
          tabIndex={-1}
          loading="lazy"
          className="pointer-events-none absolute left-0 top-0 h-[400%] w-[400%] origin-top-left scale-25 border-0"
        />
      </div>
      <div className="px-3 py-2.5">
        <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
          {template.name}
        </p>
        <p className="mt-0.5 line-clamp-1 text-xs text-neutral-400 dark:text-neutral-500">
          {template.description}
        </p>
      </div>
    </button>
  );
}

function Swatches({ theme }: { theme: AiTheme }) {
  const entries = [
    ["Background", theme.colors.background],
    ["Text", theme.colors.text],
    ["Accent", theme.colors.accent],
    ["Border", theme.colors.border],
  ] as const;
  return (
    <div className="flex shrink-0 -space-x-1">
      {entries.map(([label, hex]) => (
        <span
          key={label}
          title={`${label} ${hex}`}
          className="size-5 rounded-full border border-neutral-200 dark:border-neutral-700"
          style={{ backgroundColor: hex }}
        />
      ))}
    </div>
  );
}

function fontLabel(token: string) {
  return token.replace(/^gf:/, "");
}

function ChatBubble({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-neutral-100 px-3.5 py-2 text-sm leading-relaxed text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100">
          {message.text}
        </p>
      </div>
    );
  }
  if (message.role === "error") {
    return <p className="text-sm text-red-500">{message.text}</p>;
  }
  const { theme } = message;
  return (
    <div className="space-y-2 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
      <p>{theme.notes ?? "Here's a direction. The preview is updated."}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-neutral-400 dark:text-neutral-500">
        <Swatches theme={theme} />
        <span>
          {fontLabel(theme.fonts.heading)} / {fontLabel(theme.fonts.body)}
        </span>
        {theme.customCss ? (
          <details className="w-full">
            <summary className="cursor-pointer hover:text-neutral-700 dark:hover:text-neutral-300">
              Layout CSS ({theme.customCss.length} chars)
            </summary>
            <pre className="mt-2 max-h-40 overflow-auto rounded-md bg-neutral-50 p-2 font-mono text-[10px] leading-relaxed text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
              {theme.customCss}
            </pre>
          </details>
        ) : null}
      </div>
    </div>
  );
}
