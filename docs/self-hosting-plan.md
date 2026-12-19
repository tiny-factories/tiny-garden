# Self-hosting plan — the free "run it yourself" tier

Status: Phases 0–1 implemented (build-core extraction + `tg export`; see
`docs/self-hosting.md` for the user-facing runbook). Phases 2–3 proposed.
Last updated: 2026-08-08

Context: pricing is settling on three tiers — **Free** (3 sites, hosted), **Plus** ($5/mo,
20 sites, hosted), and **Self-hosted** (free, unlimited sites, run your own instance).
This document is the work plan for the third tier: a distributable version of tiny.garden
that a person can run themselves to spin up as many personal one-off sites as they want.

---

## 1) Goals & non-goals

### Goals

- Someone with an Are.na account and basic terminal/Vercel skills can turn their channels
  into sites **without our infrastructure** and without paying us.
- The self-hosted artifact stays close to the hosted codebase — one template set
  (`templates/`), one build engine (`src/lib/build.ts` core), no long-lived fork.
- The hosted business stays protected: billing, admin, waitlist, cron cost controls and
  plan limits are cleanly gated off in self-host mode, not deleted.
- Self-hosters do **not** need: a Stripe account, a Buttondown account, Vercel Blob, a
  wildcard domain, Discord/Umami, or (in the recommended single-user mode) even an Are.na
  OAuth application.

### Non-goals

- Multi-tenant SaaS-in-a-box. The self-hosted tier is explicitly for *personal* use
  ("as many personal one-off sites as they want"). Supporting other people's users on a
  self-hosted instance is out of scope for v1 (possible later, see Phase 3).
- Feature parity with hosted extras: custom-domain automation via the Vercel API
  (`src/lib/vercel.ts`), AI theme assist (`/api/admin/ai-site-theme`), Dropbox/Google
  Drive providers (`src/lib/providers/`), feature-request template plumbing. All optional
  or omitted in v1.
- Migration tooling between hosted and self-hosted (nice-to-have later; the static output
  is portable by construction).

---

## 2) What the app currently depends on (audit)

What a self-hoster would have to replace, configure, or have gated off. File references
are the authoritative touchpoints.

| Dependency | Where | Self-host impact |
|---|---|---|
| **Are.na OAuth app** (`ARENA_CLIENT_ID/SECRET/REDIRECT_URI`) | `src/app/api/auth/login`, `src/app/api/auth/callback` | Biggest onboarding hurdle: every self-hoster would need to register their own OAuth app at dev.are.na. Avoidable: `ArenaClient` (`src/lib/arena.ts`) just sends a Bearer token against `https://api.are.na/v3`, so a **personal access token** works identically (the repo already does this pattern with `ARENA_EXAMPLE_TOKEN`). Single-user mode can skip OAuth entirely. |
| **PostgreSQL / Prisma** | `prisma/schema.prisma`, `src/lib/db.ts`, `scripts/run-prisma.cjs`, `scripts/prisma-db-env.cjs` | Prod assumes Neon (pooler-URL detection, `DIRECT_URL` derivation, cold-start retry `withDbRetry`). A plain local Postgres already works (`db:push` docs in CLAUDE.md use `localhost:5432`). Docker-compose can ship Postgres; SQLite would need a schema provider swap — defer. Note: for a **local static build** (recommended Phase 1) the DB is only needed because `runBuild` loads/updates the `Site` row — the core generation itself doesn't need it. |
| **Stripe** | `src/app/api/billing/*`, `src/lib/pricing-tiers.ts`, `User.stripeCustomerId`, `Subscription` model | Already lazily initialized so missing keys don't break builds. Must be fully gated (routes 404, pricing UI hidden) in self-host mode. |
| **Session secret** (`SESSION_SECRET`) | `src/lib/session-crypto.ts`, `src/lib/session.ts` | Still needed for instance mode (one `openssl rand -hex 32`); irrelevant for CLI mode. |
| **Wildcard subdomains** | `src/middleware.ts` → rewrite to `/api/serve/[subdomain]`; custom domains → `/api/serve/_custom/[domain]` | Assumes `*.NEXT_PUBLIC_SITE_DOMAIN`. Good news: `*.localhost` already works for dev. Self-hosters mostly won't have a wildcard DNS/cert — needs a path-based or single-site fallback (§5). |
| **Static output: Vercel Blob vs `generated/`** | `runBuild` in `src/lib/build.ts` (`BLOB_READ_WRITE_TOKEN` branch), `src/app/api/serve/[subdomain]/route.ts` | Blob is optional today: without a token, builds write to `generated/{subdomain}/` (or `/tmp` on Vercel — ephemeral, so a Vercel self-deploy without Blob loses output between invocations). Self-host default should be the filesystem path; Blob stays an option for the deploy-to-Vercel flavor. Asset mirroring (`processAssets`) only runs in the Blob branch — filesystem builds currently hotlink Are.na CDN URLs; acceptable v1, local asset download is a Phase 1 task. |
| **Cron rebuilds** | `vercel.json` crons → `GET /api/cron/rebuild` (auth: `CRON_SECRET`), Discord notify, Neon retry | Vercel-specific scheduling. Self-host equivalents: documented external cron/systemd timer hitting the route with the secret, or "rebuild on demand" only. Cost-control knobs (`CRON_REBUILD_*`) become irrelevant defaults. |
| **Buttondown waitlist / newsletter** | `src/app/api/waitlist`, `src/app/api/newsletter/subscribe`, `src/lib/buttondown-waitlist.ts`, `src/lib/newsletter.ts`, `NEXT_PUBLIC_BUTTONDOWN_USER` | Hosted-only. Gate off. |
| **Admin surface** | `src/app/api/admin/*`, `src/app/admin`, `User.isAdmin`/`isFriend`, `ANTHROPIC_API_KEY` | Hosted-only ops tooling. Gate off (or auto-grant admin to the single user — simpler to just hide). |
| **Plan limits** | `src/app/api/sites/route.ts` (`limits = { free: 3, pro: Infinity, studio: 50 }`), `src/lib/build-limits.ts` (daily build quotas + cooldown) | Self-host = unlimited sites; keep the 5-min per-site cooldown as an Are.na-API-politeness default but drop daily caps. |
| **Analytics / notifications** | `src/lib/track.ts`, `src/lib/umami-server.ts`, `src/lib/discord-team-notify.ts` | All optional already (env-gated). Verify they no-op cleanly and document as unset. |
| **Vercel API for custom domains** | `src/lib/vercel.ts`, `POST /api/sites/[id]/domain` | Hosted-only. Gate off; self-hosters point their own DNS at their own instance. |
| **Misc Vercel assumptions** | `process.env.VERCEL` checks in `build.ts`; `predev` hook (`scripts/sync-feature-requests.mjs`); `scripts/run-build.cjs` migrate-on-build logic; hardcoded `https://tiny.garden` fallbacks for `NEXT_PUBLIC_APP_URL` and the "made with tiny.garden" footer in `runBuild` | Small cleanups; the footer should stay by default (attribution is the marketing payoff of the free tier) but the URL fallbacks should respect the instance's own config. |

Also relevant: there is already a **customer CLI** (`cli/`, `tg`, per
`docs/cli-site-management-spec.md`) — but it is a *thin API client* for the hosted service
(`DEFAULT_API = "https://tiny.garden"`, PAT auth via `src/lib/api-tokens.ts` /
`src/lib/request-auth.ts`). It contains no build logic. It is the natural home for a
local build command. Likewise `GET /api/sites/[id]/export` today returns only metadata,
not a real export — the CLI `backup --mode mirror` does the actual HTML mirroring.

---

## 3) Recommended approach

**Primary path: a local static-build mode in the existing `tg` CLI (Phase 1), enabled by
extracting a dependency-free build core out of `src/lib/build.ts` (Phase 0). Ship the
full self-hosted instance (Docker + deploy-to-Vercel, single-user token mode) as Phase 2,
reusing that same core.**

Why CLI-first:

1. **It matches the promised tier exactly.** "Unlimited personal one-off sites" is a
   static-site-generation problem, not a SaaS-hosting problem. `arena channel → HTML/CSS
   in a folder` is deployable anywhere (Netlify drop, GitHub Pages, `python -m
   http.server`, their own nginx). No database, no OAuth app, no session secret, no
   subdomain routing — four of the five hardest self-host problems disappear.
2. **The codebase is already 80% there.** `src/lib/build.ts` is mostly self-contained
   (Handlebars + `templates/` on disk + `ArenaClient`); its only hosted couplings are
   `prisma` (load site row / persist status), `@vercel/blob`, and the providers registry.
   `ArenaClient` accepts any Bearer token, so a dev.are.na personal access token replaces
   OAuth for one's own channels. The `tg` CLI scaffolding (arg parsing, config file,
   npm packaging) already exists in `cli/`.
3. **Lowest support burden.** A distributed web app means supporting other people's
   Postgres, DNS, TLS, and upgrade paths. A CLI that emits static files has almost no
   failure surface, and every bug fix ships via `npm install -g @tiny-garden/cli`.
4. **It forces the right refactor anyway.** Extracting a pure build core
   (channel data in → file map out) is the prerequisite for *any* distributable flavor,
   and it also improves the hosted codebase (testable builds, cleaner `runBuild`).

The full instance (Phase 2) still matters — some people specifically want the dashboard +
auto-rebuild experience on their own domain — but it becomes a smaller step once the core
is extracted and the hosted-only features are behind a flag.

**Gating mechanism: a `SELF_HOSTED=1` env flag, not a separate build/package.** A separate
package would drift immediately (26 templates, active feature work). A runtime flag keeps
one repo/one Docker image, is testable in CI (run the suite twice), and the hosted deploy
simply never sets it. Concretely: a tiny `src/lib/deployment-mode.ts`
(`isSelfHosted()`), consulted by billing/waitlist/admin/domain routes (return 404), the
site-limit check in `POST /api/sites`, `build-limits.ts`, and nav/pricing UI components.

---

## 4) Phased milestones

### Phase 0 — Extract the build core (prerequisite, hosted-neutral refactor)

Goal: `buildStaticSite(input): Promise<FileMap>` with **zero** imports of `prisma`,
`@vercel/blob`, or `providers/` — pure data-in/files-out.

Tasks:
- Split `src/lib/build.ts` (1,328 lines) into:
  - `src/lib/build-core.ts` — `SiteData` type, block normalization
    (`channelBlocksForTemplate`, `arenaChannelToSiteDataChannel`), Handlebars
    compile/partials, theme CSS assembly (`themeColors`/`themeFonts` → override CSS via
    `src/lib/fonts.ts`), favicon/plant SVG (`src/lib/garden-icon.ts`),
    `applyStaticPageFinishes`, directory/feature-request sub-page emission — returning an
    in-memory `Map<path, Buffer|string>` instead of writing to Blob/disk directly.
  - `src/lib/build.ts` (hosted wrapper) — keeps `runBuild(siteId)`: Prisma load/update,
    provider dispatch (`isExternalProvider`), Blob upload vs `generated/` write, error
    persistence via `src/lib/build-errors.ts`.
- Parameterize the hardcoded bits: attribution footer URL, `NEXT_PUBLIC_APP_URL`
  fallback (`https://tiny.garden`), asset strategy (`hotlink | download-local |
  blob-mirror` — the blob-only `processAssets` becomes one strategy of three).
- Keep template resolution on `templates/` via `src/lib/templates-manifest.ts` but accept
  an explicit `templatesDir` (the CLI will bundle or vendor the templates directory).
- Add a couple of golden-file tests for the core (fixture channel JSON → expected HTML) —
  currently there are none, and this refactor is exactly where regressions would hide.

Estimate: **3–5 days.** Risk: subtle behavior drift in the Blob path; mitigate with a
before/after diff of generated HTML for 2–3 real sites.

### Phase 1 — `tg export`: local static builds (the shippable self-hosted tier, v1)

Goal: `tg export --channel my-channel --template blog --out ./my-site` produces a
self-contained static site using an `ARENA_TOKEN` personal access token. No server, no DB.

Tasks:
- New subcommand in `cli/src/index.ts` (`export`, plus `export --watch` later). Token from
  `ARENA_TOKEN` env or `tg auth` config; channel/template/theme flags mirroring the
  dashboard options (`--bg/--text/--accent` already exist in `tg site theme set`).
- Package the Phase 0 core for the CLI. Two options: (a) publish
  `@tiny-garden/build-core` from a new `packages/core` workspace consumed by both `src/`
  and `cli/`; (b) simpler v1 — bundle the core into the CLI at build time (esbuild) from
  `../src/lib/`. Recommend (b) first, (a) when the API stabilizes. Templates ship inside
  the npm package (`files` array in `cli/package.json`) with `--templates-dir` override.
- Implement the `download-local` asset strategy: fetch Are.na CDN images into
  `out/assets/` and rewrite URLs (adapt `processAssets`/`rewriteUrls` from the Blob path)
  so exports are durable and don't hotlink.
- Docs: `cli/README.md` section + a `/docs` page on the marketing site ("Self-hosted"
  tier explainer: get a token at dev.are.na, run two commands, drag the folder to
  Netlify/GitHub Pages).
- Update pricing page copy (`src/lib/pricing-tiers.ts` / pricing UI) to present the
  third tier as "free, self-hosted, via the CLI".

Estimate: **1 week.** This alone lets the owner announce the self-hosted tier.

### Phase 2 — Self-hosted instance: single-user mode + Docker + deploy-to-Vercel

Goal: run the whole app (dashboard, rebuilds, serving) on your own hardware or Vercel
account, without Stripe/Buttondown/OAuth-app setup.

Tasks:
- `SELF_HOSTED=1` gating (`src/lib/deployment-mode.ts`), applied to:
  `src/app/api/billing/*`, `src/app/api/waitlist`, `src/app/api/newsletter/subscribe`,
  `src/app/api/admin/*`, `src/app/api/sites/[id]/domain` (+ `src/lib/vercel.ts` callers),
  the `limits` map in `src/app/api/sites/route.ts` (unlimited), daily quotas in
  `src/lib/build-limits.ts` (keep the 5-minute cooldown), and hosted-only UI (pricing,
  waitlist, admin nav, upgrade prompts).
- **Single-user token auth**: when `ARENA_PERSONAL_TOKEN` is set, `/login` shows a
  "continue" button instead of Are.na OAuth; the callback path is replaced by
  upsert-user-from-token (fetch `/v3/me` with the token, create the one `User` row with
  `arenaToken`). OAuth env vars become optional; multi-user OAuth still works if the
  self-hoster registers their own app (document both).
- **Serving without a wildcard** (§5): `SITE_SERVE_MODE=path` support — path-prefixed
  serving at `/s/[subdomain]/…` reusing the `/api/serve/[subdomain]` handler, and a
  `single` mode that maps the instance root to one designated site. Middleware
  (`src/middleware.ts`) branches on the mode.
- **Docker**: `Dockerfile` (Next standalone output) + `docker-compose.yml` with Postgres
  16; entrypoint runs `prisma migrate deploy` (reuse `scripts/run-prisma.cjs` — verify
  the Neon pooler heuristics in `scripts/prisma-db-env.cjs` pass through plain
  `postgresql://` URLs untouched). Persist volumes for Postgres and `generated/`
  (filesystem output is the default; no Blob).
- **Deploy-to-Vercel button**: docs + `vercel.json` guidance. Must require either
  `BLOB_READ_WRITE_TOKEN` (their own Blob store) or a warning that filesystem output
  doesn't persist on serverless (`/tmp` branch in `runBuild`). Keep the cron entry; Vercel
  auto-sets `CRON_SECRET`. Honestly document that Docker/VPS is the better self-host
  target and Vercel-self-deploy is the convenience path.
- Rebuild scheduling for Docker: document `curl -H "Authorization: Bearer $CRON_SECRET"
  http://localhost:3000/api/cron/rebuild` in cron/systemd, or add a tiny in-process
  interval when `SELF_HOSTED=1` (opt-in env, e.g. `REBUILD_INTERVAL_MINUTES`).
- `.env.self-hosted.example` with the minimal set (§6) and a `docs/self-hosting.md`
  runbook.

Estimate: **2 weeks** (gating 2–3 days, single-user auth 2 days, serve modes 2–3 days,
Docker + entrypoint 2 days, Vercel flavor + docs 2–3 days, testing both modes 2 days).

### Phase 3 — Polish / optional follow-ons (post-launch, prioritize by demand)

- Publish `@tiny-garden/build-core` properly (workspace package) and let third parties
  build templates against the documented `SiteData` contract.
- SQLite option for the Docker image (Prisma provider swap — needs a second schema file
  or `prisma generate` templating; only worth it if compose+Postgres proves to be a
  barrier).
- `tg export --watch` / `tg export --all` (loop over channels), GitHub Action recipe
  ("rebuild my site nightly and push to Pages") — this is effectively self-hosted cron
  with zero servers and is likely the most-used deliverable of the whole tier.
- Optional multi-user self-hosted instances (bring-your-own Are.na OAuth app), if
  communities ask for it.

Estimate: **~1 week** for the first two bullets; the rest demand-driven.

---

## 5) Subdomain routing degradation

Hosted relies on `*.tiny.garden` (middleware rewrite → `/api/serve/[subdomain]`).
Self-hosters usually have one hostname and no wildcard cert. Plan (Phase 2):

- `SITE_SERVE_MODE=subdomain` (default; current behavior — works out of the box on
  `*.localhost` in dev and for self-hosters who do set up wildcard DNS).
- `SITE_SERVE_MODE=path` — sites at `https://host/s/{subdomain}/…`. Implementation:
  middleware detects the `/s/` prefix on the app domain and rewrites to
  `/api/serve/{subdomain}` with `x-tiny-garden-site-path` set to the remainder, same as
  the wildcard branch today. Caveat to fix during implementation: generated pages must
  use **relative** URLs for intra-site links/assets (directory sub-pages emitted by
  `emitDirectoryBlockPages` and `site.url` in `SiteData` need to respect a base path —
  add `basePath` to the Phase 0 core input).
- `SITE_SERVE_MODE=single` — `ROOT_SITE_SUBDOMAIN=<slug>` maps the instance root to one
  site (the "I just want my one site at mydomain.com" case; also what a custom domain
  pointed at a Docker instance should do).

CLI exports (Phase 1) sidestep this entirely — output is plain static files with relative
paths, servable from any path on any host.

---

## 6) Env / config changes

New:

| Var | Mode | Purpose |
|---|---|---|
| `SELF_HOSTED=1` | instance | Master gate: disables billing/waitlist/admin/domain-API/plan-limits, switches copy |
| `ARENA_PERSONAL_TOKEN` | instance | Single-user auth; makes `ARENA_CLIENT_ID/SECRET/REDIRECT_URI` optional |
| `ARENA_TOKEN` | CLI | Token for `tg export` (or via `tg auth` config file) |
| `SITE_SERVE_MODE` | instance | `subdomain` (default) \| `path` \| `single` |
| `ROOT_SITE_SUBDOMAIN` | instance | Site served at root when mode=`single` |
| `REBUILD_INTERVAL_MINUTES` | instance (optional) | In-process rebuild loop for Docker (else external cron + `CRON_SECRET`) |

Minimal self-hosted instance env: `SELF_HOSTED=1`, `ARENA_PERSONAL_TOKEN`,
`SESSION_SECRET`, `DATABASE_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_DOMAIN`
(+ `CRON_SECRET` if using external cron). Everything else (Stripe, Buttondown, Umami,
Discord, Blob, Vercel API, Anthropic, Dropbox/GDrive) must be verifiably optional — most
already are; Phase 2 includes a "boot with nothing else set" smoke test.

Minimal CLI env: `ARENA_TOKEN` only.

---

## 7) Open questions for the owner

1. **Licensing / repo strategy.** Options: (a) open-source the whole repo (simplest,
   maximally credible "self-hosted, free" claim; AGPL-3.0 deters competitors from
   rehosting it as a paid service, MIT does not); (b) keep the repo private and
   open-source only `@tiny-garden/build-core` + CLI + templates (protects the hosted app;
   enough for Phase 1, but Phase 2's Docker instance then requires either a source-
   available license or shipping images without source). Also decide: are the 26
   templates part of the open package (recommended — they're the product's charm) and do
   we accept template PRs? The current `cli/package.json` says `UNLICENSED` — needs
   changing before any npm publish.
2. **Attribution footer.** `runBuild` hardcodes the "made with tiny.garden" footer. Keep
   mandatory in self-hosted output, on by default but removable, or removable freely?
   (Recommendation: on by default, documented flag to disable — goodwill beats enforcement.)
3. **Support boundaries.** Is self-hosted officially unsupported (GitHub issues only)?
   Suggest stating this explicitly on the pricing page to protect maintenance time.
4. **Does the self-hosted tier include Dropbox/Google Drive providers?** They require
   per-hoster OAuth apps (see `docs/integrations.md`) — recommend Are.na-only for v1.
5. **Vercel self-deploy stance.** Fully supported flavor (implies supporting other
   people's Blob stores + Neon) or documented-but-best-effort? Recommendation:
   best-effort; Docker and CLI are the supported paths.
6. **Naming/positioning.** Is the CLI-export flavor sufficient to *launch* the tier
   (recommended — it can ship weeks earlier), with the full instance following? Pricing
   page copy should be honest about which exists at launch.
7. **Update channel.** For Docker: `latest` tag + release notes, or versioned tags only?
   Who builds/publishes images (GitHub Actions → GHCR suggested)?

---

## 8) Effort summary

| Phase | Deliverable | Estimate |
|---|---|---|
| 0 | Build-core extraction + golden tests | 3–5 days |
| 1 | `tg export` local static builds + docs + pricing-page copy | ~1 week |
| 2 | `SELF_HOSTED` instance: gating, token auth, serve modes, Docker, Vercel button, runbook | ~2 weeks |
| 3 | Core package publish, watch/CI recipes, SQLite (demand-driven) | ~1 week+ |

Total to a launchable tier (Phases 0–1): **~2 weeks.** Full self-hosted instance:
**~4–5 weeks** cumulative, parallelizable with hosted feature work after Phase 0 lands.
