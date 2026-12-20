/** Sites dashboard grid view: wraps 1 → 2 → 3 columns as the window widens. */
export const SITES_GRID_CLASS = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3";

/** Templates gallery: 1 col on narrow, 2-up on sm+; last row odd card spans full width. */
export const SITE_CARD_GRID_CLASS =
  "grid grid-cols-1 gap-3 sm:grid-cols-2 sm:[&>*:nth-last-child(1):nth-child(odd)]:col-span-2";
