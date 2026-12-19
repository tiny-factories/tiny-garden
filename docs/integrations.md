# Integrations — sources beyond Are.na

> Status: **research / proposal**. Nothing here is built yet. This doc scopes what it would
> take to let people build a tiny.garden site from sources *other* than Are.na — cloud
> storage folders (Dropbox, Google Drive, Proton Drive) and stock/photo services (Unsplash) —
> either instead of or alongside Are.na.

## The idea

Today tiny.garden turns an **Are.na channel** into a static website. The mental model is:
*a container of ordered blocks → a page*. That model generalizes cleanly. Lots of systems
are "a container of assets":

- an **Unsplash collection** (or a photographer's own uploads) → a photography site
- a **Dropbox / Google Drive / Proton Drive folder** of images, PDFs, videos, and text → a site
- (future) an S3/R2 bucket, an iCloud shared album, a Notion database, a local upload

If we can map each of these onto the same internal shape we already feed to templates, then
**every existing template works with every new source** for free. That's the whole bet.

## How Are.na is wired in today (the coupling to undo)

The current pipeline is Are.na-specific end to end. The pieces that assume Are.na:

| Layer | File | Are.na assumption |
| --- | --- | --- |
| Auth | `src/app/api/auth/callback/route.ts`, `src/lib/session.ts` | User row stores a single `arenaToken`; session carries `arenaToken` / `arenaUserId` |
| User model | `prisma/schema.prisma` → `User` | `arenaId`, `arenaUsername`, `arenaToken` are required columns |
| Site model | `prisma/schema.prisma` → `Site` | A site points at one `channelSlug` / `channelTitle` |
| API client | `src/lib/arena.ts` | `ArenaClient` (channels, blocks, pagination, rate limiting) |
| Build | `src/lib/build.ts` | `runBuild` fetches via `ArenaClient`; `normalizeBlock(ArenaBlock) → TemplateBlock` |
| Rebuilds | cron sweeps | Detects change via Are.na `updated_at`; pauses on `arena:401` |

The good news: the **output** contract is already source-agnostic. Templates only see
`SiteData` (`src/lib/build.ts:233`) — a `channel` header, a list of `TemplateBlock`s
(`image` / `text` / `link` / `media` / `attachment`), and `site` metadata. Nothing in a
`.hbs` template knows the word "Are.na." So the work is entirely on the *ingest* side: get any
source to produce `SiteData`, and the rest of the machine (theming, blob mirroring, subdomain
serving, custom domains, rebuild cron) already works.

## Proposed abstraction: a `SourceProvider` interface

Introduce a provider seam so Are.na becomes *one* implementation instead of *the* implementation.

```ts
// Shape only — illustrative, not final
interface SourceProvider {
  id: "arena" | "unsplash" | "dropbox" | "gdrive" | ...;

  // OAuth / connect
  authorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<ProviderAccount>;   // tokens + external user id
  refresh?(account: ProviderAccount): Promise<ProviderAccount>; // short-lived tokens

  // Pick a "container" (channel / collection / folder)
  listContainers(account: ProviderAccount): Promise<Container[]>;

  // Fetch container → the shape build.ts already understands
  fetchSiteData(account: ProviderAccount, containerRef: string): Promise<SiteData>;

  // Rebuild support: has anything changed since we last built?
  changeToken?(account, containerRef): Promise<string>;   // etag/cursor/updated_at
}
```

Data-model changes this implies:

- **Accounts, not one token.** Replace `User.arenaToken` with a `ConnectedAccount` table
  (`provider`, `externalId`, `accessToken`, `refreshToken`, `expiresAt`, `scopes`). A user can
  connect several. Are.na stays the first row; migration keeps existing users working.
- **Sites reference a provider + container.** Add `Site.provider` (default `"arena"`) and
  generalize `channelSlug`/`channelTitle` to `containerRef`/`containerTitle` (keep the columns,
  rename semantics, or add new ones and backfill).
- **Rebuild cron** learns per-provider change detection and per-provider auth-failure pausing
  (today's `arena:401` logic → `<provider>:401`).

The blob-mirroring step in `build.ts` (`downloadAndUploadAsset`) is already provider-neutral:
it just needs a URL to fetch. The **key per-provider question** is therefore *"can we get a
fetchable URL for each asset, and are we allowed to re-host it?"* — which is exactly where the
providers differ most (see below).

## Cross-cutting concerns

- **Re-hosting rights.** tiny.garden mirrors assets to Vercel Blob today. Some providers'
  terms forbid downloading/re-hosting (notably Unsplash — must hotlink) or hand out only
  short-lived URLs (Dropbox temporary links, Google Drive thumbnails) that *force* re-hosting.
  This drives whether mirroring is even legal/possible per source.
- **Short-lived tokens.** Are.na tokens are long-lived; Dropbox and Google issue short-lived
  access tokens + refresh tokens. The account layer needs a refresh path before every build.
- **OAuth app review / verification.** Each platform gates production usage differently
  (user caps, app review, security assessments). This is often the *largest* real cost — see
  per-provider notes.
- **Text/markdown as first-class.** Are.na has native Text blocks. Drive folders don't — a
  `.md`/`.txt` file should normalize to a `text` block (render markdown), and folder file
  ordering (name, or a manifest file) has to substitute for Are.na's explicit block order.
- **Ordering & metadata.** Are.na gives explicit `position`, titles, and descriptions. Folders
  give filenames and timestamps. We need a convention (filename prefixes? a `manifest.json`?
  EXIF? sidecar `.md`?) to recover title/caption/order.

## Candidate sources

<!-- RESEARCH-PENDING: per-provider sections filled from API research below -->

### Unsplash — _feasible, but with a hard hotlinking constraint_

**Fit:** the natural "photography site" source. A collection maps to a container; each photo maps
to an `image` block. Aspect-ratio bento layouts we already have (the Photography template) fit
perfectly since the API returns `width`/`height` and even a `blur_hash` for placeholders.

**Auth:** for **public** collections/photos a public **Client-ID** key is enough
(`Authorization: Client-ID <key>`) — no per-user OAuth needed. OAuth is only required to reach a
user's *private/unlisted* collections (`read_collections` scope). So a v1 could skip OAuth
entirely and just take an Unsplash username or collection URL.

**Endpoints** (base `https://api.unsplash.com`):
- `GET /users/:username/collections` — list a user's collections
- `GET /collections/:id/photos` — photos in a collection
- `GET /users/:username/photos` — a user's own uploads
- Pagination: `page`, `per_page` (**max 30**); `X-Total` header for counts.
- Photo fields: `urls.{raw,full,regular,small,thumb}`, `width`, `height`, `description`,
  `alt_description`, `blur_hash`, `user.name`, `user.username`, `user.links.html`, `links.html`,
  `links.download_location`.

**Rate limits:** Demo **50 req/hr**; Production **5,000 req/hr** (verify current number in the
app dashboard — docs surfaces disagreed 1,000 vs 5,000). Image fetches from `images.unsplash.com`
do **not** count. Production requires manual app review for guideline compliance.

**⚠️ The dealbreaker for our current pipeline — no re-hosting.** Unsplash's API Guidelines
require **hotlinking** the URLs under `photo.urls.*` directly; *"Downloading and re-hosting images
is not allowed."* This directly conflicts with `downloadAndUploadAsset` in `build.ts`, which
mirrors every asset to Vercel Blob. For Unsplash we would have to **special-case the build to skip
mirroring and emit the raw `images.unsplash.com` URLs** (they support Imgix resize params, so we
can still request sized variants). Re-hosting is only allowed via a negotiated "photo views beacon"
exception from Unsplash's API team — not something to build on.

Other binding obligations, all enforceable at template-render time:
- **Trigger the download endpoint** (`GET` on `photo.links.download_location`) when a
  download-like action occurs — a tracking ping, separate from views.
- **Attribution + backlink on every page**: credit the photographer *and* Unsplash, linking to
  the photographer's profile with `?utm_source=tiny_garden&utm_medium=referral` UTM params. This
  would need to be baked into the photography template(s) when the source is Unsplash.
- No replicating Unsplash's core experience (wallpaper apps, unofficial clients); no selling
  unaltered photos. Keep `ixid`/`utm` params on image URLs.
- Displaying a photographer's **own** photos does **not** relax any of the above — obligations
  attach to the API-delivered image, not to who displays it.

**Implication:** Unsplash is the *easiest to connect* (no OAuth for public content) but the
*most constrained to display* (no mirroring; mandatory attribution UI). It forces the build engine
to learn a "hotlink-only, don't mirror" mode — useful groundwork, but a real change.

### Dropbox — _feasible; the cleanest "pick a folder" fit_

**Fit:** a folder maps to a container; each file maps to a block by type (image → `image`,
PDF/video → `attachment`, `.md`/`.txt` → `text`). We control the bytes, so blob mirroring works
as-is (no hotlinking mandate like Unsplash).

**Auth:** OAuth 2 authorization-code, tokens sent as `Bearer`. Two things to plan for:
- **Short-lived access tokens (~4 h) + refresh tokens.** Add `token_access_type=offline` to the
  authorize URL to get a refresh token; the account layer must refresh before each cron rebuild.
  This is the main reason we need `ConnectedAccount.refreshToken` / `expiresAt` columns.
- **App type = Full Dropbox** is required to let users pick an *arbitrary existing* folder. ("App
  folder" is least-privilege but forces content into `/Apps/tiny.garden/`, worse UX.)
- Scopes: `files.metadata.read` + `files.content.read` (core). Add `sharing.write` only if using
  permanent shared links instead of downloading bytes.

**Endpoints** (POST `https://api.dropboxapi.com/2/…`; content host for bytes/thumbnails):
- `/2/files/list_folder` (+ `/continue` for pagination via `cursor`/`has_more`) — entries carry
  `name`, `id`, `path_lower`, `size`, `server_modified`, `content_hash`, `media_info`.
- `/2/files/download` — pull raw bytes into our blob storage at build time (**recommended path**).
- `/2/files/get_thumbnail_v2` / `/2/files/get_thumbnail_batch` (≤25/call) — sized thumbnails
  (`w256h256` … `w2048h1536`) for images and PDFs; good for gallery grids.
- Link options if we ever hotlink instead of mirror: `/2/files/get_temporary_link` (**expires
  ~4 h, token-bound — unusable for a static site**) or `create_shared_link_with_settings` +
  `?raw=1` (permanent, but bills the user's account bandwidth quota). **Prefer downloading bytes.**

**Change detection (rebuilds):** store the folder `cursor`; register a **webhook** (echo the GET
`challenge`, verify `X-Dropbox-Signature`). On a change POST (which only says *which account*
changed, not what), call `list_folder/continue` with the stored cursor to get the exact
diff — including `deleted` tags — then rebuild. Server-to-server alternative with no public
endpoint: `/2/files/list_folder/longpoll`. This maps neatly onto our existing cron model.

**Production gate:** apps start in **Development** (≤500 users, but once **50 users** link you have
**2 weeks** to get production approval or new links freeze). Approval reviews least-privilege scope
choice and branding/ToS compliance — Full Dropbox access with clear justification is the ask.

**Verdict:** best all-around cloud-drive candidate — we own the bytes (mirroring intact), change
detection fits the cron, and the only real new machinery is token refresh + the 50-user approval
step. This is the reference implementation for the `SourceProvider` seam.

### Google Drive — _feasible; hinges on picking the right scope_

**Fit:** same folder→container model as Dropbox; we own the bytes, so mirroring is intact.

**The one decision that matters — use `drive.file` + Google Picker, never `drive.readonly`:**

| | `drive.file` (non-sensitive) | `drive.readonly` (restricted) |
| --- | --- | --- |
| Grants | only files/folders the user picks via the Google Picker | all of the user's Drive |
| Verification | light (brand/consent) | full |
| Security audit | **none** | **annual third-party CASA assessment** (~weeks–months, ~$500–$4,500/yr) |

Because tiny.garden downloads bytes to a server, `drive.readonly` would *definitely* trigger the
recurring CASA audit. The **Google Picker** flow sidesteps it: the user picks **one folder** in
Google's own picker (`setIncludeFolders(true)` + `setSelectFolderEnabled(true)`), and *the act of
picking* grants our `drive.file` token access to that folder's contents — no broad scope, no CASA.
This is the equivalent of Are.na's "pick a channel" step, and it's a hard requirement, not a
preference.

**Endpoints** (`https://www.googleapis.com/drive/v3`):
- `files.list?q="'FOLDER_ID' in parents and trashed=false"` — direct children; paginate with
  `pageToken`; use a `fields` mask (`id,name,mimeType,imageMediaMetadata,videoMediaMetadata,size,
  modifiedTime,md5Checksum,parents`). Subfolders must be walked manually (single-parent model).
- `files.get?alt=media` — download blob bytes (images/PDF/video) to re-host.
- `files.export` — for Google Docs/Sheets/Slides (can't use `alt=media`); **export capped at 10 MB**.
- Note: `thumbnailLink` / `webContentLink` are **short-lived and auth-gated — do not hotlink**.
  We must download + re-host (which we already do). `md5Checksum` lets us skip unchanged blobs.

**Change detection:** `changes.getStartPageToken` → store cursor → `changes.list` each cycle,
persisting `newStartPageToken`. The feed is **account-wide** (no server-side folder filter), so we
filter client-side by `parents`, *or* — simpler for a small folder — just re-`files.list` and diff
on `modifiedTime`/`md5Checksum`. `changes.watch` gives a webhook but carries no detail (still must
call `changes.list`).

**Quotas:** generous (per-project ~1M units/min; `files.list`=100 units, downloads=200). The real
ceiling is **1 TB/day egress** — matters only for video-heavy folders. Unverified apps have a
**100-user lifetime cap**; `drive.file` clears with light verification (~days), no CASA.

**Verdict:** very feasible and roughly the same shape as Dropbox, *provided* we commit to the
`drive.file` + Picker path. The Picker adds a client-side selection step (unlike Dropbox's
server-side folder listing), but it's what keeps us out of the expensive restricted-scope regime.

### Proton Drive — _not feasible today; do not pursue_

**Verdict: no clean integration is possible**, and it's not a matter of effort — it's
architectural. Two independent blockers:

1. **No third-party API or OAuth.** Proton offers no production third-party OAuth and no
   supported public Drive API. A Proton Drive **SDK** appeared in preview (2025–2026,
   `github.com/ProtonDriveApps/sdk`), but Proton explicitly states (Jan 2026) that *"authentication
   and other Proton-specific modules required for standalone third-party integrations are not yet
   supported"* — it's for contributors and Proton's own clients. OAuth-for-external-apps and a
   public Drive API are both still open, unfulfilled feature requests.
2. **End-to-end encryption.** Every file/folder is encrypted client-side with a hierarchical key
   tree rooted in keys derived from the user's account password; Proton's servers only ever hold
   ciphertext. tiny.garden's build server would receive **encrypted blobs it cannot decrypt** —
   there's no server-side token that grants "read decrypted files" the way Are.na / Dropbox /
   Google Drive tokens do. Even Proton's **public share links** return an encrypted payload; the
   decryption key lives in the URL *fragment* (`#…`) and is applied client-side, so a server
   `fetch()` gets ciphertext, not files. There is **no WebDAV** either.

The only ingest paths that exist are anti-patterns: (a) `rclone`'s reverse-engineered Proton
backend, which needs the user's **full email + password + 2FA + mailbox password** (asking users
to hand us their Proton master credentials — reckless), or (b) manual export/upload by the user
(no "connection" at all). **Recommendation: skip Proton Drive.** Revisit only if Proton ships
supported third-party OAuth + a public API. For privacy-minded users who'd want Proton, the
honest answer is the manual-upload path shared with all providers.

## Provider comparison at a glance

| Provider | Auth | We own the bytes? (mirror OK) | Change detection | Biggest gate | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Are.na** (today) | OAuth, long-lived token | ✅ yes | `updated_at` | — | shipped |
| **Unsplash** | Client-ID (public) or OAuth | ❌ **no — must hotlink** | collection `updated_at` | mandatory attribution UI + no re-host | feasible, constrained |
| **Dropbox** | OAuth + refresh (short-lived) | ✅ yes | webhook + cursor | Full-Dropbox app review (50-user trigger) | **best cloud-drive fit** |
| **Google Drive** | OAuth `drive.file` + Picker | ✅ yes | Changes API cursor | must use `drive.file` to dodge CASA | feasible |
| **Proton Drive** | none (no 3rd-party API) | n/a | n/a | E2E encryption — architectural | **skip** |

Two structural facts fall out of the table:
- **Unsplash is the odd one out.** Every other source lets us download+mirror bytes (matching the
  current pipeline). Unsplash forbids it, so it needs a "hotlink-only" build mode *and* attribution
  baked into templates. It's the biggest *build-engine* change even though it's the easiest connect.
- **Dropbox and Google Drive are nearly the same integration** — folder → blocks, we own the bytes,
  cursor-based change detection. Build one well and the second is mostly a second `SourceProvider`.

## Recommended sequencing

1. **Refactor to the `SourceProvider` seam first (no new provider yet).** Extract today's Are.na
   path behind the interface; add the `ConnectedAccount` table and `Site.provider`/`containerRef`
   with a migration that backfills existing sites to `provider="arena"`. Ship with Are.na still the
   only provider — pure internal refactor, zero user-visible change, fully testable against current
   behavior. This is the highest-leverage step and de-risks everything after it.
2. **Unsplash second — cheap to connect, exercises "hotlink-only" mode.** No OAuth needed for public
   collections, so it validates the multi-provider UI (source picker → container picker → template)
   with minimal auth work. Forces the build engine to support "don't mirror, emit source URLs +
   attribution," which is genuinely new and worth doing early on the simplest source. Pairs
   naturally with the existing Photography template. *(Watch: attribution + download-ping compliance
   are required, not optional.)*
3. **Dropbox third — the first real cloud-drive folder integration.** Full folder→blocks pipeline,
   token refresh, and webhook+cursor rebuilds. This is the reference implementation of the
   "generic asset bucket" idea the request is really about. Establishes the file-type→block
   normalization (`.md`→text, image→image, pdf/video→attachment) and the folder-ordering
   convention (see open questions).
4. **Google Drive fourth — reuse Dropbox's normalization; add the Picker.** Mostly a new provider
   adapter plus the client-side Google Picker selection step. Commit to `drive.file` to avoid CASA.
5. **Proton Drive — not planned.** Revisit only if Proton ships supported third-party OAuth + API.

A reasonable smaller first cut: do **step 1 + step 3 (Dropbox)** only, since Dropbox is the truest
expression of the "connect a folder / generic asset bucket" ask. Unsplash can slot in whenever the
photography angle is a priority.

## Open questions

- **Folder → ordered blocks convention.** Are.na gives explicit `position`, titles, and per-block
  descriptions. A bare folder gives filenames + timestamps. What's the ordering and metadata
  convention? Options: sort by filename (with numeric prefixes like `01-…`), sort by modified time,
  an optional `manifest.json`/`order.txt`, sidecar `.md` files for captions, or EXIF for photos.
  Needs a product decision before Dropbox/Drive normalization is finalized.
- **Text/markdown handling.** Should `.md`/`.txt` files render as `text` blocks (markdown → HTML)?
  Almost certainly yes — it's what makes a folder feel like a channel. Confirm the markdown pipeline
  and sanitization.
- **Unsplash mirroring exception.** Is the mandatory attribution UI + hotlink-only mode acceptable
  product-wise, or do we pursue the "photo views beacon" exception with Unsplash's API team to allow
  mirroring? Default assumption: comply (hotlink + attribution), don't negotiate.
- **Multiple connected accounts + billing.** Does the free-plan "1 site" limit stay per-user
  regardless of provider? Can one site mix sources (e.g., an Are.na channel + a Dropbox folder), or
  is a site always exactly one container? (Recommend: one container per site for v1.)
- **Rebuild cost / cron load.** Dropbox webhooks and Drive `changes.watch` need endpoints + channel
  renewal; the simpler path is cursor/`modifiedTime` polling in the existing cron. Which per
  provider? Also fold provider auth-failure pausing into the current `arena:401` logic
  (→ `dropbox:401`, `gdrive:401`).
- **Token security.** `ConnectedAccount` will hold refresh tokens for Dropbox/Google. Confirm
  encryption-at-rest for these the way `arenaToken` is handled today, plus a revoke/disconnect path.
- **Which templates are source-appropriate?** Photography/Gallery fit Unsplash and image folders;
  Blog/Feature-Requests assume text. The template picker may want to filter or reorder by source.
