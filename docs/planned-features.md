# Planned features

Features we have decided to build, written as of 2026-12-18. For what exists today, see [`features.md`](features.md). Requests from users come in through [`feature-reviews.md`](feature-reviews.md).

1. [Site settings and a shared editor](#1-site-settings-and-a-shared-editor)
2. [Password protection](#2-password-protection)
3. [Search engine visibility](#3-search-engine-visibility)
4. [Draw your plant](#4-draw-your-plant)
5. [Bring your own theme and agent](#5-bring-your-own-theme-and-agent)

---

## 1. Site settings and a shared editor

### Today

`/sites/[id]` (`src/app/sites/[id]/page.tsx`, about 1,000 lines) has two tabs (`SettingsTab = "settings" | "theme"`):

- **Settings**: template picker, plant icon, publish, rebuild, custom domain, export and delete.
- **Theme**: color and font tokens (`ThemeTokensPillEditor`), `theme.css` and `styles.css` file tabs in CodeMirror, and a live preview.

`/site/new` (`src/app/site/new/page.tsx`) has its own template picker, preview and AI theme workspace. The two pages build the same things in different ways.

### Plan

- **Remove the Theme tab** from `/sites/[id]`. It becomes a settings page only.
- **Add a shared site editor** used by both `/site/new` and an existing site. It contains:
  - The template picker
  - Theme tokens (colors and fonts)
  - The `theme.css` and `styles.css` code editor
  - The live preview
  - The AI theme workspace (for the Custom template)
- From settings, an **Edit design** button opens the editor for that site. A route such as `/sites/[id]/edit` would work. `/site/new` uses the same editor component, with "create" in place of "save".
- **Make settings a clear set of sections**, each saved separately:
  - **General**: site name or channel, subdomain, plant icon
  - **Publishing**: publish or unpublish, rebuild, last build and any build error
  - **Domain**: custom domain, plus the new [password](#2-password-protection) and [search engine](#3-search-engine-visibility) settings
  - **Data**: export or backup
  - **Danger zone**: delete the site

### Implementation notes

- Move the editor state out of `sites/[id]/page.tsx` into components, for example `src/components/site-editor/`. Candidates are the theme draft and its parsing (`parseThemeCss` / `formatThemeCss`), the preview URL, and CSS loading and saving.
- The editor takes a mode: `{ mode: "new" }` or `{ mode: "edit", siteId }`. In "new" mode it previews with mock data (`/api/templates/preview`). In "edit" mode it previews the real channel (`/api/sites/[id]/preview`).
- The APIs can stay as they are (`PATCH /api/sites/[id]`, `/theme`, `/css`). This is mostly a front-end refactor.
- Update the `/docs` page and `features.md` once it ships.

### Open questions

- Should `/site/new` let people choose theme tokens and CSS before creating the site, or only the template, with the full editor opening right after creation?
- Do changes in the editor save as you go, or with an explicit Save button? Either way, the page should warn about unsaved changes before you leave.

---

## 2. Password protection

Let an owner require a password before anyone can view their site.

### Plan

- In the Domain section of settings: a **Password protect this site** toggle and a password field. The page shows whether a password is set, never the password itself.
- Visitors see a simple password page served by tiny.garden. It uses the site's plant icon and title, and ideally the site's theme colors.
- The correct password sets a signed cookie that lasts for a period such as 30 days. The cookie is scoped to that site's host, so it works on both the subdomain and the custom domain.
- Changing the password signs out everyone who was let in.

### Implementation notes

- **Schema**: add `passwordHash String?` and `passwordVersion Int @default(0)` to `Site`. Bump the version on every change so old cookies stop working. Hash with a slow hash such as scrypt (`node:crypto`), never store plaintext. Remember to run `migrate deploy` in production by hand (Vercel builds don't).
- **Enforce it in the serve routes**: `/api/serve/[subdomain]` and `/api/serve/_custom/[domain]`. Check the cookie before returning any file, not only `index.html`.
- **Caching**: protected responses must use `Cache-Control: private, no-store`. Today the route sends `public, max-age=300`, which a CDN could cache and show to others.
- **Blob storage risk**: if the site's Blob files are public, anyone with the Blob URL can skip the password. Protected sites need private Blob storage, or files served only through the serve route. Check `blobUrl` handling and the `/api/asset` proxy for this.
- **Brute force**: rate limit password attempts per site and IP.
- **Other ways in**: export/backup and the OG image route must not leak a protected site's content. Protected sites should not appear in featured sites.
- Protected sites should also send `noindex` (see section 3).

### Open questions

- Is this a paid feature (Pro and Studio) or free?
- One shared password per site, or several (for example, one per client)?

---

## 3. Search engine visibility

Let an owner choose whether search engines should index the site.

### Plan

- In the Domain section of settings: an **Allow search engines to index this site** toggle, on by default. A short note explains that this is a request; well-behaved crawlers follow it but it is not access control (that is what the password is for).

### Implementation notes

- **Schema**: add `allowIndexing Boolean @default(true)` to `Site`.
- When indexing is off:
  - Serve `/robots.txt` for the site as `User-agent: *` / `Disallow: /`. This needs a route in the serve handlers, since sites don't have one today.
  - Add `<meta name="robots" content="noindex, nofollow">` to every generated page. Do this in the same place in `src/lib/build.ts` where the favicon `<link>` is injected.
  - Send an `X-Robots-Tag: noindex, nofollow` header from the serve routes. This also covers non-HTML files and takes effect without a rebuild.
- Because the meta tag is baked in at build time, changing the toggle should start a rebuild. Alternatively, use only the header and `robots.txt`, which take effect immediately.
- Consider also excluding AI crawlers (GPTBot, ClaudeBot, CCBot and similar) as a separate option.

### Open questions

- Should no-index sites also be hidden from tiny.garden's own featured-sites gallery and sitemap?

---

## 4. Draw your plant

Today each site gets a procedural 16×16 pixel plant (`src/lib/garden-icon.ts`, seeded by `iconSeed`). **Grow new plant** in settings picks a new random seed (`POST /api/sites/[id]/icon`). The plant is used as the favicon and in the site footer.

### Plan

- **Draw mode**: a pixel editor next to "Grow new plant" where people paint their own plant.
  - Tools: pencil, eraser, fill, eyedropper, undo and redo, clear.
  - A palette that starts with the generator's colors (stem greens, `FLOWER_HUES`), and allows custom colors.
  - **Start from a generated plant**: load the current procedural plant into the canvas and edit it from there.
  - Live preview at favicon size, at footer size, and on a light and a dark background.
- **Higher resolution**: try 24×24 and 32×32 grids alongside 16×16.
  - The generator should work at any grid size. Today `SIZE = 16` is fixed and the drawing logic assumes it.
  - Compare how each size reads as a 16px favicon. More detail can turn to mush at small sizes, so this needs a visual test before we pick a default.
  - Drawn plants could allow a size choice, with 16×16 as the default.

### Implementation notes

- **Schema**: add `iconPixels String?` to `Site`: JSON `{ size, palette, pixels }`, or a compact string. When it is set, it takes priority over `iconSeed`. "Grow new plant" clears it and goes back to procedural mode.
- Validate on the server: allowed sizes only, a limited palette length, and valid color values. Render the SVG on the server with the existing `gridToRects` so a drawn plant can never inject markup.
- `GET /api/sites/[id]/icon` currently sends `Cache-Control: immutable` for a year. That breaks as soon as the icon can change in place. Add a version to the URL (for example `?v=updatedAt`) or shorten the cache.
- `build.ts` reads `iconSeed` for the favicon and the inline footer SVG (around line 1224). It needs to prefer `iconPixels`. Saving a drawing should prompt a rebuild, as the UI already does for a new seed.
- Everywhere else the plant appears should show drawn plants too: the sites dashboard (`src/app/sites/page.tsx`), `src/app/api/sites/route.ts`, the nav, the preview column and template previews all use `garden-icon`.
- Keep the growing animation (`growing`, `growCycleKey`, `sproutActive`) for procedural plants. A drawn plant could "grow in" pixel by pixel.

### Open questions

- Do we keep the stem, foliage and bloom layers (`generatePlantSVGLayered`) for drawn plants? That would mean three drawing layers, or no layered animation for drawn plants.
- Should people be able to share a drawn plant, or put it in a public "garden" of plants?

---

## 5. Bring your own theme and agent

Added 2026-12-19.

**Status:** the theme file and upload are built (2026-12-19). It is one Markdown file (`src/lib/theme-file.ts`) holding a fenced `json` theme block plus a guide for people and agents: fields, fonts, how tokens are injected, block types, and the template's markup and CSS. Download it with `GET /api/theme-file?template=slug` (public, so agents can fetch it) or with the editor's current theme via `POST /api/theme-file`. Upload `.md`, `.json` or `.css` on `/site/new` (`POST /api/theme-file/import`). Connecting your own agent is still open.

Before this, a theme came from a preset template, the token editor, or our AI prompt on `/site/new` (`/api/ai-site-theme`, rate limited per plan in `src/lib/ai-theme-limits.ts`). There is no way to bring a design from outside, or to work on a theme with your own tools.

### Plan

- **Download a theme doc**: a single file that describes how to theme a tiny.garden site. It covers:
  - The token names (`--color-bg/text/accent/border`, `--tg-font-heading/body`) and the font list
  - The `SiteData` and block shape a template receives, with sample markup for each block type
  - The class names and rules from `docs/template-design-standards.md`
  - A current theme, if the site has one, in the same JSON shape the AI returns (`{ colors, fonts, customCss, notes }`)
- **Upload a theme**: on `/site/new` (and later in the [shared editor](#1-site-settings-and-a-shared-editor)), drop in a theme file and the preview updates. Accept:
  - Our theme JSON (round-trips with the download)
  - A plain CSS file, which goes into `customCss`
  - Possibly a brand or design doc (Markdown, PDF) that we pass to the AI prompt as a reference to build from
- **Connect your own agent**: let people work on a site's theme from their own AI agent (Claude, Cursor, ChatGPT and so on) instead of our chat.
  - Expose read and write of a site's theme through the API, with an API token scoped to themes.
  - Possibly an MCP server with tools like `get_theme_doc`, `get_theme`, `preview_theme` and `set_theme`.
  - The agent's changes show in the live preview the same way our chat's do.

### Implementation notes

- The theme doc can be generated from what already exists: `docs/templates-theming.md`, `docs/template-design-standards.md`, the `SiteData` type and the AI system prompt in `src/lib/ai-site-theme.ts`. Keep one source so the doc, the AI prompt and the templates don't drift.
- Uploaded themes must go through the same checks as AI output: `parseAiThemeJson` and `themeToDbFields` for tokens, and `sanitizeCustomCss` for CSS. Never trust uploaded CSS or JSON raw.
- API tokens already exist (`ApiToken` with a `scopes` field, Bearer auth in `src/lib/request-auth.ts`). A `themes` scope fits there.
- An agent that writes themes uses our builds, not our model, so it doesn't count against the AI limits. Theme saves that trigger a rebuild still count against the build limits (`src/lib/build-limits.ts`).
- Paywall: saving custom themes is Pro-only in `/api/sites/[id]/theme`. Decide whether upload and agent access follow that rule.

### Open questions

- One file or a bundle? A single Markdown doc is easiest for agents to read. A zip with the template source would let people edit layout, not just theme.
- Should uploads allow full custom templates (`index.hbs`), or stay limited to tokens and CSS? Custom Handlebars means sandboxing and review.
- MCP server or plain REST API plus a doc first? REST plus the doc is smaller, and most agents can use it.
- Does a reference doc (brand guide, mood board) count as an AI request for rate limiting? It does if we send it to our model.

