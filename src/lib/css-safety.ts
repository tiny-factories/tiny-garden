/**
 * Helpers for safely embedding user- or third-party-controlled CSS into HTML `<style>` elements.
 *
 * `<style>` content is raw text to the HTML parser: the only way to escape it is a closing
 * `</style` tag. Neutralising that sequence is enough to keep CSS from becoming markup, while
 * leaving legitimate CSS (including `<` in media-query range syntax) intact.
 *
 * Sources that must go through `escapeCssForStyleTag` before injection: saved site CSS,
 * channel `styles.css` blocks (Are.na content — may be written by channel collaborators),
 * AI-generated CSS, and theme override CSS.
 */

/** Make CSS safe to place between `<style>` and `</style>`. */
export function escapeCssForStyleTag(css: string): string {
  // `<\/style` is equivalent CSS (`\/` is an escaped `/`) but no longer closes the element.
  // Also defuse `<!--`, which can change how some parsers treat the rest of the raw text.
  return css.replace(/<\/(?=style)/gi, "<\\/").replace(/<!--/g, "<\\!--");
}

/**
 * Allow-list for a single CSS color value (hex, named colors, rgb()/hsl()/oklch() etc.).
 * Rejects anything that could end a declaration or rule (`;`, `{`, `}`, `:`), quotes, or `<`.
 */
const SAFE_CSS_COLOR = /^[#a-zA-Z0-9(),.%\s/+-]{1,64}$/;

export function isSafeCssColor(value: unknown): value is string {
  return typeof value === "string" && SAFE_CSS_COLOR.test(value.trim());
}

/** Returns the trimmed color if safe, otherwise null. */
export function safeCssColor(value: unknown): string | null {
  return isSafeCssColor(value) ? value.trim() : null;
}

/** Google Font family names: letters, digits, spaces (e.g. "Source Serif 4"). */
const SAFE_FONT_FAMILY_NAME = /^[A-Za-z0-9 ]{1,64}$/;

export function isSafeFontFamilyName(name: string): boolean {
  return SAFE_FONT_FAMILY_NAME.test(name);
}
