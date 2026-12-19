# Features

What tiny.garden does today, as built in this repo (as of 2026-12-18). Each section points at the code that owns it. Use this as the baseline when planning changes; the audit docs in [`docs/audit/`](audit/) reference these areas.

Features we've decided to build are in [`planned-features.md`](planned-features.md). Running costs and break-even are in [`pricing-and-costs.md`](pricing-and-costs.md). Requested and future features live in [`feature-reviews.md`](feature-reviews.md) (synced from Are.na) and [`future-template-recommendations.md`](future-template-recommendations.md).

## Accounts and auth

- **Are.na OAuth login**: `/login` → `/api/auth/login` → `/api/auth/callback`, with an OAuth `state` parameter (`src/lib/oauth.ts`).
- **Encrypted, authenticated cookie sessions** using AES-GCM (`src/lib/session.ts`, `src/lib/session-crypto.ts`, `src/lib/session-cookie-options.ts`).
- **Auth guard** on dashboard routes in `src/middleware.ts`.
- **Account page** (`/account`) with **account deletion** (`POST /api/account/delete`).
- **Personal API tokens** for the CLI: create, list and revoke them (`/api/tokens`, `src/lib/api-tokens.ts`). Tokens are hashed, have a prefix, and support scopes, expiry and a last-used time. `src/lib/request-auth.ts` accepts either a session or a token.
- **Roles**: `isAdmin` (admin area) and `isFriend` (friend accounts get paid features for free).

## Sites

- **New site flow** (`/site/new`): pick an Are.na channel (search, or your own channels), pick a template, then pick a subdomain (`src/components/site-channel-picker.tsx`, `/api/channels`, `/api/channels/search`, `/api/channels/[slug]/preview`).
- **Sites dashboard** (`/sites`) with a grid or list view, search (`/api/sites/search`), publish status badges, and procedural plant icons (`src/lib/garden-icon.ts`, `/api/sites/[id]/icon`).
- **Site settings** (`/sites/[id]`):
  - Change the template (only slugs that exist on disk are allowed: `isKnownTemplateSlug`)
  - Theme tokens for colors and fonts (`/api/sites/[id]/theme`, `src/lib/theme-css-tokens.ts`, `src/lib/fonts.ts`)
  - A custom CSS editor built on CodeMirror (`/api/sites/[id]/css`, `src/components/ide-text-editor.tsx`)
  - Live preview (`/api/sites/[id]/preview/[[...path]]`, `src/components/site-preview-column.tsx`)
  - Publish and unpublish, manual rebuild (`/api/sites/[id]/build`), and delete
  - Custom domain: add, verify and remove it through the Vercel API (`/api/sites/[id]/domain`, `src/lib/vercel.ts`)
  - Export or backup (`/api/sites/[id]/export`)
- **Channel CSS**: a stylesheet stored in the channel itself is applied to the site (`src/lib/channel-styles.ts`).
- **Build errors** are saved on the site (`lastBuildError`) and shown in the UI (`src/lib/build-errors.ts`).

## Build and hosting

- **Static site generator** (`src/lib/build.ts`): fetches channel data from Are.na (`src/lib/arena.ts`), normalizes blocks (image, text, link, media, attachment) into `SiteData`, renders Handlebars templates, and writes static HTML and CSS.
- **Storage**: Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set, otherwise the local `generated/{subdomain}/` directory.
- **Serving**: middleware rewrites wildcard subdomains (`*.tiny.garden`) to `/api/serve/[subdomain]`, and custom domains to `/api/serve/_custom/[domain]`.
- **Asset proxy** at `/api/asset`, hardened against SSRF.
- **Automatic rebuilds**: a Vercel cron runs every 15 minutes (`/api/cron/rebuild`) for friend, Pro and Studio accounts.
- **Build limits** (`src/lib/build-limits.ts`): a 5-minute cooldown per site. Daily limits are 10 builds (free), 100 (pro) and 500 (studio). Every build is logged in `BuildRequest`.
- **Static HTML helpers** for generated pages (`src/lib/site-static-html.ts`).

## Templates (22)

Templates live in `templates/{slug}/` (`index.hbs`, optional `block.hbs`, `style.css`, `meta.json`). They are found on disk automatically (`src/lib/templates-manifest.ts`, `GET /api/templates`).

| Template | Summary |
|---|---|
| blank | Minimal starting point for custom CSS |
| blog | A vertical stream of mixed blocks |
| campaign | Full-screen landing page with a background image |
| case-study | Challenge → process → outcome narrative |
| course | Syllabus laid out in modules |
| custom | Blog layout plus an AI-generated theme and CSS |
| directory | Sortable, searchable list with per-block pages |
| document | Docs layout with a sidebar |
| event | Schedule, details and registration |
| feature-requests | Voting board; Are.na comments count as votes |
| feed | Grid styled like an Are.na channel |
| finder | File-browser views: icons, list and columns |
| gallery | Masonry grid with a detail dialog |
| homepage | Single landing page with a list of links |
| library | Catalog of documents |
| link-in-bio | Mobile-first profile with links |
| map | List of places with coordinates |
| photography | Cinematic dark masonry grid |
| portfolio | Showcase built around large images |
| presentation | Slides with keyboard navigation |
| slideshow | Image slideshow with a thumbnail grid |
| timeline | Vertical timeline ordered by date |

The changelog, ecommerce, press-kit and team templates are being removed in the current working tree.

- **Template gallery** (`/templates`) shows live example channels. Admins assign them in `/admin/template-channels` (`TemplateExampleChannel`).
- **Template previews** (`/api/templates/preview`) use mock data (`src/lib/mock-data.ts`).
- **Theming contract**: see [`templates-theming.md`](templates-theming.md).

## AI

- **AI site theme generation** for the Custom template (`src/lib/ai-site-theme.ts`, `/api/ai-site-theme`), using the Anthropic SDK. Open to all signed-in users with per-plan daily limits and a burst limit (`src/lib/ai-theme-limits.ts`); admins are unlimited.
- **Theme files**: download a Markdown theme guide (`/api/theme-file`) that a person or AI agent can edit, and upload it (or a `.json` / `.css` file) on `/site/new` (`src/lib/theme-file.ts`).

## CLI (`tg`)

The `cli/` package will be published as `@tiny-garden/cli`. It authenticates with personal API tokens. Commands:

- `auth login` and `auth whoami`
- `new --wait`
- `search`
- `site css edit`
- `site theme set`
- `site refresh --wait`
- `site backup --mode html|mirror`

There is also a marketing page at `/cli`, with an animated terminal demo, and a spec in [`cli-site-management-spec.md`](cli-site-management-spec.md).

## Billing

- **Stripe checkout** (`/api/billing/checkout`) and webhooks (`/api/billing/webhook` and `/api/billing/webhook-thin`). Stripe is loaded lazily, so it isn't needed at build time.
- **Pay-what-you-can pricing** (`src/lib/pricing-tiers.ts`, `src/components/pay-what-you-can-pricing.tsx`):
  - Individual: Free, Low $3, Medium $8 or High $15
  - Studio: Low $15, Medium $28 or High $50
  - Paid plans unlock automatic rebuilds and higher limits.
- **Plan badges** (`PlanTierBadge`).

## Marketing site

- **Landing page** (`/`) with an animated hero, feature cards, a template ticker, a featured-sites gallery and pricing.
- **About** (`/about`), **Docs** (`/docs`, with a block-type table and notes for each template), **CLI** (`/cli`) and **Templates** (`/templates`).
- **Dynamic OG images** (`/api/og`).
- **Newsletter and waitlist** signups through Buttondown (`/api/newsletter/subscribe`, `/api/waitlist`).
- **Featured sites**: admins can toggle them (`/api/admin/feature`).

## Admin

- **Dashboard** (`/admin`) with stats (`/api/admin/stats`) and billing overview (`/api/admin/billing`).
- **All sites** (`/admin/sites`), with forced rebuilds (`/api/admin/sites/[id]/build`).
- **Template example channels** (`/admin/template-channels`).

## Ops and integrations

- **Analytics**: Umami on the client (`src/lib/track.ts`) and on the server (`src/lib/umami-server.ts`).
- **Discord team notifications** through a webhook (`src/lib/discord-team-notify.ts`).
- **Feature-request sync**: an Are.na channel is synced to `docs/feature-reviews.md` (`scripts/sync-feature-requests.mjs`, run on `predev`).
- **Prisma migrations**, run by hand in production. See the scripts in `package.json`.
