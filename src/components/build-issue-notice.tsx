"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/button";
import type { BuildIssue, BuildIssueAction } from "@/lib/build-error-display";

/**
 * Amber notice explaining why a site's last update failed, with the one action that fixes it.
 * `compact` is for dashboard cards/rows; the full variant sits above the site settings preview.
 */
export function BuildIssueNotice({
  issue,
  onRetry,
  retrying = false,
  settingsHref,
  onChooseChannel,
  compact = false,
  className = "",
}: {
  issue: BuildIssue;
  /** Shown for retryable issues. Omit to hide the button. */
  onRetry?: () => void;
  retrying?: boolean;
  /** For "change-channel": link to site settings. Omit when already on the settings page. */
  settingsHref?: string;
  /** For "change-channel" on the settings page itself (e.g. scroll to the channel picker). */
  onChooseChannel?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const renderAction = (kind: BuildIssueAction): ReactNode => {
    const label = issue.actionLabel ?? "Choose channel";
    if (kind === "login") {
      // Plain <a>: OAuth login is a route handler redirect, not a client-side page.
      return (
        <a
          href="/api/auth/login"
          className="inline-flex shrink-0 items-center justify-center rounded border border-amber-300 bg-white px-2.5 py-1 text-xs text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-900/50"
        >
          Log in again
        </a>
      );
    }
    if (kind === "change-channel" && settingsHref) {
      return (
        <Button href={settingsHref} variant="secondary" size="inline" className="shrink-0 bg-white dark:bg-neutral-900">
          {label}
        </Button>
      );
    }
    if (kind === "change-channel" && onChooseChannel) {
      return (
        <Button variant="secondary" size="inline" className="shrink-0 bg-white dark:bg-neutral-900" onClick={onChooseChannel}>
          {label}
        </Button>
      );
    }
    if (kind === "retry" && onRetry) {
      return (
        <Button
          variant="secondary"
          size="inline"
          className="shrink-0 bg-white disabled:opacity-60 dark:bg-neutral-900"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? "Updating…" : "Try again"}
        </Button>
      );
    }
    return null;
  };

  const action = renderAction(issue.action);

  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100 ${
        compact ? "px-2.5 py-2" : "px-3 py-2.5"
      } ${className}`}
    >
      <AlertTriangle
        className={`shrink-0 text-amber-500 ${compact ? "mt-px size-3.5" : "mt-0.5 size-4"}`}
        strokeWidth={2}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>{issue.title}</p>
        <p
          className={`mt-0.5 leading-snug text-amber-800/90 dark:text-amber-200/80 ${
            compact ? "text-[11px] line-clamp-3" : "text-xs"
          }`}
          title={compact ? issue.message : undefined}
        >
          {issue.message}
        </p>
        {compact && action ? <div className="mt-2">{action}</div> : null}
      </div>
      {!compact ? action : null}
    </div>
  );
}
