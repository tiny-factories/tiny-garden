"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/button";
import type { BuildIssue, BuildIssueAction } from "@/lib/build-error-display";

/**
 * Amber notice explaining why a site's last update failed, with the one action that fixes it.
 * `compact` is a one-line pill for dashboard cards/rows (message on hover); `floating` makes it
 * opaque with a shadow so it can sit over a site preview. The full variant sits above the
 * site settings preview.
 */
export function BuildIssueNotice({
  issue,
  onRetry,
  retrying = false,
  settingsHref,
  onChooseChannel,
  compact = false,
  floating = false,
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
  floating?: boolean;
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
          {retrying ? "Updating…" : (issue.actionLabel ?? "Try again")}
        </Button>
      );
    }
    return null;
  };

  const action = renderAction(issue.action);

  if (compact) {
    // One line: icon, short title, action. The full explanation is on hover (title attr).
    return (
      <div
        role="status"
        title={issue.message}
        className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-amber-900 dark:text-amber-100 ${
          floating
            ? "border-amber-300 bg-amber-50 shadow-md dark:border-amber-700 dark:bg-amber-950"
            : "border-amber-200 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-950/30"
        } ${className}`}
      >
        <AlertTriangle className="size-3.5 shrink-0 text-amber-500" strokeWidth={2} aria-hidden />
        <p className="min-w-0 flex-1 truncate text-xs font-medium">{issue.title}</p>
        {action}
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100 ${className}`}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" strokeWidth={2} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{issue.title}</p>
        <p className="mt-0.5 text-xs leading-snug text-amber-800/90 dark:text-amber-200/80">{issue.message}</p>
      </div>
      {action}
    </div>
  );
}
