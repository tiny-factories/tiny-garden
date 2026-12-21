/**
 * Customer-facing explanation for Site.lastBuildError.
 *
 * The raw value is an internal string (e.g. "arena:401|Are.na API error: 401 Unauthorized"
 * or "Are.na API error: 503 Service Unavailable"). Customers see a reason plus the one
 * action that fixes it; the raw string stays on the admin pages.
 *
 * Client-safe: no server imports.
 */

export type BuildIssueAction =
  /** Are.na token expired/revoked — logging in again stores a fresh token (and clears arena:401). */
  | "login"
  /** Channel deleted/private/renamed — pick another channel in site settings. */
  | "change-channel"
  /** Temporary failure — rebuilding usually works. */
  | "retry";

export type BuildIssueKind = "auth" | "channel" | "arena-unavailable" | "local-only" | "unknown";

export interface BuildIssue {
  kind: BuildIssueKind;
  title: string;
  message: string;
  action: BuildIssueAction;
  /** Button text when the default for the action doesn't fit (e.g. "Reconnect"). */
  actionLabel?: string;
}

function arenaStatus(raw: string): number | null {
  const m = raw.match(/Are\.na API error: (\d{3})/);
  return m ? parseInt(m[1]!, 10) : null;
}

export function describeBuildError(
  lastBuildError: string | null | undefined,
  opts: { hasLiveVersion?: boolean } = {}
): BuildIssue | null {
  if (!lastBuildError) return null;
  const raw = lastBuildError;
  const status = arenaStatus(raw);
  const stillOnline = opts.hasLiveVersion
    ? " Your site is still online as it was last updated, but it won't pick up new blocks until this is fixed."
    : "";

  // Matches BUILD_ERROR_LOCAL_ONLY in build-errors.ts (not imported: that module is server-side).
  if (raw.startsWith("local:unpublished")) {
    return {
      kind: "local-only",
      title: "Not published",
      message: `This version was built on a development computer, so it isn't live on tiny.garden.${
        opts.hasLiveVersion ? " Visitors still see the last published version." : ""
      } Rebuild it on tiny.garden to publish it.`,
      action: "retry",
      actionLabel: "Rebuild",
    };
  }

  if (raw.startsWith("arena:401") || status === 401 || status === 403) {
    return {
      kind: "auth",
      title: "Reconnect your Are.na account",
      message: `Your Are.na login has expired, so we can't read this channel.${stillOnline} Log in again to reconnect.`,
      action: "login",
    };
  }

  if (raw.startsWith("arena:404") || status === 404) {
    return {
      kind: "channel",
      title: "Channel not found",
      message: `We couldn't find this site's Are.na channel. It may have been deleted, made private, or replaced.${stillOnline} Choose a channel in Settings to start updating again.`,
      action: "change-channel",
    };
  }

  if (status === 429 || (status !== null && status >= 500)) {
    return {
      kind: "arena-unavailable",
      title: "Couldn't reach Are.na",
      message: `Are.na was unavailable the last time we tried to update this site.${stillOnline} Reconnect to pick this channel again or a different one.`,
      action: "change-channel",
      actionLabel: "Reconnect",
    };
  }

  return {
    kind: "unknown",
    title: "Last update failed",
    message: `Something went wrong while updating this site.${stillOnline} Try again, and contact us if it keeps happening.`,
    action: "retry",
  };
}
