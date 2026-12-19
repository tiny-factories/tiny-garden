/** localStorage key for the /sites grid/list choice. */
export const SITES_VIEW_MODE_KEY = "tinygarden:sites-view-mode";

/**
 * Inline script for the root layout <head>: copies the saved /sites view mode onto
 * `<html data-sites-view>` before first paint, so the server-rendered loading
 * skeleton can show grid or list placeholders (via CSS) without flashing the wrong
 * one. The legacy "single" value maps to grid. Must stay dependency-free.
 */
export const SITES_VIEW_MODE_INIT_SCRIPT = `try{var v=localStorage.getItem(${JSON.stringify(
  SITES_VIEW_MODE_KEY
)});document.documentElement.dataset.sitesView=v==="list"?"list":"grid"}catch(e){}`;
