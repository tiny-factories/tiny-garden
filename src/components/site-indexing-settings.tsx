"use client";

import { useState } from "react";

const COMMON_LANGS = ["en", "de", "es", "fr", "it", "ja", "ko", "nl", "pt", "pt-BR", "sv", "zh", "zh-Hant"];

export interface SiteIndexingValues {
  noindex: boolean;
  allowAiTraining: boolean;
  showOnExplore: boolean;
  lang: string;
}

/** Explore listing, search engines, AI crawlers and page language for one site (Settings tab). */
export function SiteIndexingSettings({
  siteId,
  initial,
  onSaved,
}: {
  siteId: string;
  initial: SiteIndexingValues;
  onSaved?: (values: SiteIndexingValues) => void;
}) {
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const dirty =
    values.noindex !== saved.noindex ||
    values.allowAiTraining !== saved.allowAiTraining ||
    values.showOnExplore !== saved.showOnExplore ||
    values.lang.trim() !== saved.lang;

  async function save() {
    setStatus("saving");
    setError(null);
    const body = { ...values, lang: values.lang.trim() || "en" };
    const res = await fetch(`/api/sites/${siteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error || "Could not save");
      setStatus("error");
      return;
    }
    setSaved(body);
    setValues(body);
    setStatus("saved");
    onSaved?.(body);
  }

  const checkbox =
    "mt-0.5 size-4 shrink-0 rounded border-neutral-300 accent-neutral-900 dark:border-neutral-700 dark:accent-neutral-100";

  return (
    <div className="space-y-4">
      <label className="flex items-start gap-3 text-sm text-neutral-700 dark:text-neutral-300">
        <input
          type="checkbox"
          className={checkbox}
          // Hidden from search engines implies hidden from Explore (its links are crawlable).
          checked={!values.showOnExplore || values.noindex}
          disabled={values.noindex}
          onChange={(e) => setValues({ ...values, showOnExplore: !e.target.checked })}
        />
        <span>
          Hide from Explore
          <span className="block text-[11px] leading-snug text-neutral-400 dark:text-neutral-500">
            Keeps this site off{" "}
            <a href="/explore" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-neutral-600 dark:hover:text-neutral-300">
              tiny.garden/explore
            </a>
            , the public list of sites, and out of the homepage&apos;s featured sites.
          </span>
        </span>
      </label>
      <label className="flex items-start gap-3 text-sm text-neutral-700 dark:text-neutral-300">
        <input
          type="checkbox"
          className={checkbox}
          checked={values.noindex}
          onChange={(e) => setValues({ ...values, noindex: e.target.checked })}
        />
        <span>
          Hide from search engines
          <span className="block text-[11px] leading-snug text-neutral-400 dark:text-neutral-500">
            Asks search engines and AI crawlers not to index this site, and keeps it off Explore. Anyone with the link can still visit it.
          </span>
        </span>
      </label>
      <label className="flex items-start gap-3 text-sm text-neutral-700 dark:text-neutral-300">
        <input
          type="checkbox"
          className={checkbox}
          checked={!values.allowAiTraining}
          disabled={values.noindex}
          onChange={(e) => setValues({ ...values, allowAiTraining: !e.target.checked })}
        />
        <span>
          Block AI training crawlers
          <span className="block text-[11px] leading-snug text-neutral-400 dark:text-neutral-500">
            Disallows GPTBot, ClaudeBot, CCBot, Google-Extended and similar in robots.txt. Search engines can still list the site.
          </span>
        </span>
      </label>
      <label className="block text-sm text-neutral-700 dark:text-neutral-300">
        Page language
        <input
          list="site-lang-options"
          value={values.lang}
          onChange={(e) => setValues({ ...values, lang: e.target.value })}
          className="mt-1 block w-32 rounded border border-neutral-200 bg-transparent px-2 py-1 text-sm dark:border-neutral-700"
          aria-describedby="site-lang-help"
        />
        <datalist id="site-lang-options">
          {COMMON_LANGS.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
        <span id="site-lang-help" className="mt-1 block text-[11px] leading-snug text-neutral-400 dark:text-neutral-500">
          A language code such as en, fr or pt-BR. Changing it rebuilds the site.
        </span>
      </label>
      {(dirty || status !== "idle") && (
        <div className="flex items-center gap-3">
          <button
            onClick={save}
            disabled={!dirty || status === "saving"}
            className="px-3 py-1.5 text-sm bg-neutral-900 text-white rounded hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-white transition-colors disabled:opacity-50"
          >
            {status === "saving" ? "Saving..." : !dirty && status === "saved" ? "Saved" : "Save"}
          </button>
          {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
        </div>
      )}
    </div>
  );
}
