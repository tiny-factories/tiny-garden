# Template design standards

The house style for tiny.garden templates, taken from the ones that work best
(**Blog**, **Feed**, **Photography Story**, **Timeline**, **Gallery**). New
templates, and restyles of old ones, should follow this so every site feels
like part of one family. Theming mechanics, meaning how the `--color-*` and
`--tg-font-*` tokens get injected, are covered in
[`templates-theming.md`](./templates-theming.md).

## The shared base

Every template's `style.css` starts with the **tiny.garden template base (v1)**
block. Copy it from `templates/event/style.css`, everything above the
"Template layout" banner. Keep it identical across templates. Template-specific
layout goes below the banner. The build only ships one `style.css` per
template, so the base is copied into each file rather than imported.

The base provides:

| Token / class | Purpose |
| --- | --- |
| `--tg-bg/text/accent/border` | Reads the theme (`--color-*`), with Blog's defaults as fallbacks |
| `--tg-muted` / `--tg-subtle` / `--tg-hinted` | Text mixed to 55% / 12% / 4%. Use these for secondary text, dividers and hovers. **Never hard-code greys.** |
| `--tg-sans` / `--tg-display` / `--tg-mono` | Body, heading and label fonts. Inter is the fallback; Fira Code for mono. |
| `--tg-measure` 680px, `--tg-wide` 1120px, `--tg-gutter` 24px (20px on mobile) | Reading width, wide layouts, side padding |
| `.tg-intro`, `-title`, `-description`, `-meta` | Page header: 96/56px padding, 40px/700/-0.03em title, 18px muted description |
| `.tg-label` | Mono, 11px, uppercase, 0.1em tracking, muted. Used for dates, types, counts and the footer. |
| `.tg-title`, `.tg-lead`, `.tg-prose` | Block title (24px/600), muted lead, rich text (16px/1.75) |
| `.tg-figure`, `.tg-embed` | Images get a 1px subtle border; embeds are 16:9 |
| `.tg-card` | Link card: 1px subtle border, hinted background on hover, 72px thumbnail |
| `.tg-button` | Attachment download: mono uppercase, inverts on hover |
| `.tg-footer` | Rule plus mono label row: "{channel} on Are.na" · owner |

## Rules

1. **Colour comes only from tokens.** Use `--tg-*` (or `--color-*` with a
   fallback). Don't hard-code `#666`-style greys or blue links. If a template
   looks right with the default theme and wrong with a dark theme, it's
   breaking this rule.
2. **One accent, used sparingly.** Use it for hover states and the occasional
   highlight. Body links inherit the text colour with a subtle underline.
3. **Type scale:** 40 (intro) / 24 (block title) / 18 (lead) / 16 (body) /
   14 (card description) / 11 (mono label). Headings get negative tracking.
4. **Metadata is always a mono label.** That covers dates, block types,
   counts, providers and file types. No small grey sans text.
5. **Structure comes from 1px rules, not boxes.** Separate items with
   `--tg-subtle` dividers. Use a full-strength `--tg-border` rule only at the
   top of a list or table, and above the footer. Avoid shadows, and avoid
   rounded corners except on avatars and pins.
6. **Generous vertical rhythm.** Use 40–56px between blocks and 96px above
   the intro. Never stack blocks with less than 24px between them.
7. **Every block type renders.** Image, text, link, media and attachment all
   need a styled state. The canonical markup is in
   `templates/event/block.hbs`, inside the `.ev-what` wrapper.
8. **Footer:** the channel on Are.na plus the owner. Don't add "Built with
   tiny.garden"; the build already appends a "made with tiny.garden" footer
   to every site.
9. **Responsive at 600px.** Smaller gutter and intro, and multi-column rows
   collapse to one column.
10. **Class names in HBS must match the CSS.** Event, Library, Link in Bio,
    Map and Case Study were "broken" because their stylesheets targeted class
    names the markup never used.

## Template status (Dec 2026 audit)

| Template | Status |
| --- | --- |
| Blog, Feed, Photography Story, Timeline, Gallery | Reference designs. Left as-is. |
| Event | Rebuilt on the base as a schedule: a date and type column next to the content. |
| Library | Rebuilt as a catalog table (thumbnail, title, type, date). Each row expands to show the block. |
| Link in Bio | Rebuilt: a centred 520px column, bordered link list, then the other blocks. |
| Map / Places | Rebuilt: a sticky grid map next to a numbered list. Pins now actually render; coordinates are parsed from `lat, lon` in a block's title or description. |
| Case Study | Rebuilt: numbered sections ("01 — image"), with visuals breaking out to 920px. |
| Campaign | Hero kept. Body moved onto the base (the old body mixed alignments and ignored theme tokens). |
| Directory, Document, Finder, Feature Requests, Portfolio, Presentation, Slideshow | Fine visually. Their own tokens predate the base; migrate when touched. |
| Homepage | Near-duplicate of Campaign (1 site). Candidate to hide. |
| Blank, Custom | Intentionally unstyled starting points. |

## Tests

`tests/templates.test.ts` renders every template through the real preview route and enforces parts of these rules, so `npm test` fails when a template breaks them:

- Every template renders the sample channel with no `[object Object]`, unrendered `{{…}}` or stray `undefined`, and picks up theme tokens.
- Templates on the shared base must render text, link, attachment and media blocks (rule 7).
- Templates on the shared base must style every class used in their markup (rule 10). Classes on `<html>`/`<body>` and BEM modifiers of styled classes are exempt.
- Templates on the shared base, and Custom, must not hard-code colours outside `:root` token definitions (rule 1). For a deliberate exception, such as white text on a hero photo, end the line with `/* tg-allow-color: reason */`.
- Templates rendered at the same time each keep their own block partial.

