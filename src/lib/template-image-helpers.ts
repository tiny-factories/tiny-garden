import type HandlebarsNS from "handlebars";

/**
 * `{{imgDims}}` inside a block partial → ` width="W" height="H"` from the Are.na original's
 * pixel size (all variants share its aspect ratio). Lets browsers reserve space before the
 * image loads (no layout shift). Paired with IMG_DIMS_CSS so the attributes never fight
 * template CSS.
 */
export function registerImageHelpers(hb: typeof HandlebarsNS): void {
  hb.registerHelper("imgDims", function (this: { image?: { width?: number; height?: number } }) {
    const w = this?.image?.width;
    const h = this?.image?.height;
    if (!w || !h) return "";
    return new hb.SafeString(` width="${Math.round(w)}" height="${Math.round(h)}"`);
  });
}

/** Zero-specificity: any template rule that sets img height still wins. */
export const IMG_DIMS_CSS = "<style>:where(img[width][height]){height:auto}</style>";
