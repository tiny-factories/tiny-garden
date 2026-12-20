"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { SiteChannelSettingsCard } from "@/components/site-channel-settings-card";

/**
 * "Reconnect" from a build issue: pick the site's channel again (retries the update)
 * or move the site to a different channel. Native <dialog> for focus trap + Esc.
 */
export function ReconnectChannelModal({
  siteId,
  subdomain,
  channelSlug,
  channelTitle,
  otherSitesChannelSlugs,
  onReselectCurrent,
  onChannelUpdated,
  onClose,
}: {
  siteId: string;
  subdomain: string;
  channelSlug: string;
  channelTitle: string;
  otherSitesChannelSlugs: Set<string>;
  onReselectCurrent: () => void;
  onChannelUpdated: (next: { channelSlug: string; channelTitle: string }) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself) closes.
        if (e.target === ref.current) ref.current?.close();
      }}
      aria-labelledby="reconnect-channel-title"
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-lg border border-neutral-200 bg-white p-0 text-neutral-900 shadow-xl backdrop:bg-black/40 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100"
    >
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="reconnect-channel-title" className="text-base font-medium">
              Reconnect {subdomain}
            </h2>
            <p className="mt-1 text-xs leading-snug text-neutral-500 dark:text-neutral-400">
              Pick <span className="font-medium text-neutral-700 dark:text-neutral-200">{channelTitle}</span>{" "}
              again to retry the update, or choose a different channel. Your address stays the same.
            </p>
          </div>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="-mr-1 -mt-1 rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4">
          <SiteChannelSettingsCard
            variant="modal"
            siteId={siteId}
            channelSlug={channelSlug}
            channelTitle={channelTitle}
            otherSitesChannelSlugs={otherSitesChannelSlugs}
            onReselectCurrent={onReselectCurrent}
            onChannelUpdated={onChannelUpdated}
            onDone={() => ref.current?.close()}
          />
        </div>
      </div>
    </dialog>
  );
}
