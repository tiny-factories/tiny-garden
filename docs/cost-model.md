# Cost model — running & maintaining tiny.garden

Purpose: ground pricing decisions in the real cost structure of the system, not guesses.
Prices below are current as of **July 2026** (see Sources). All figures are estimates with
stated assumptions — adjust the assumption cells, not the conclusions.

## TL;DR

- **Fixed baseline is ~$40–50/mo** regardless of how few users you have (Vercel seat + Neon
  kept awake by the cron + optional email). You need ~5–6 paying users just to cover this.
- **Marginal cost per site is tiny** (pennies) until traffic scales — storage and build
  compute are negligible.
- **The dominant variable cost is image bandwidth, and the current architecture pays for it
  twice.** Generated sites store images in **private** Vercel Blob and stream every image
  through a serverless function (`/api/asset`, `/api/serve/[subdomain]`). So each image byte
  is billed as **Blob data transfer ($0.05/GB)** *and* **Vercel egress bandwidth ($0.15/GB
  past the 1 TB free tier)** ≈ up to **$0.20/GB**. This is the #1 cost and the #1
  optimization lever.
- **The 15-minute cron keeps Neon awake 24/7**, turning a scale-to-zero database into an
  always-on one (~$15–25/mo that could largely be reclaimed).

## Unit prices (July 2026)

| Service | Meter | Price | Included on plan |
|---|---|---|---|
| Vercel Pro | seat | $20/user/mo | + $20/mo usage credit |
| Vercel Pro | egress bandwidth | $0.15/GB overage | 1 TB/mo included |
| Vercel Pro | function invocations | $0.60/M | fluid compute |
| Vercel Pro | function CPU | $0.128/CPU-hr | 1000 GB-hr included |
| Vercel Pro | function memory | $0.0106/GB-hr | (see above) |
| Vercel Pro | edge middleware | included | 10M invocations/mo |
| Vercel Blob | storage | $0.023/GB-mo | — |
| Vercel Blob | data transfer | $0.05/GB | **does not** count against the 1 TB egress |
| Neon (Launch) | compute | $0.106/CU-hr (1 CU = 1 vCPU/4 GB) | no monthly minimum |
| Neon (Launch) | storage | $0.35/GB-mo | — |
| Buttondown | email/marketing | ~$9/mo (subscriber tier) | optional; waitlist + newsletter |
| Umami | analytics | $0 self-host / free tier, or ~$20/mo cloud | — |
| Anthropic | AI theme (admin only) | tokens, ~$1/mo | negligible |
| Stripe | payments | 2.9% + $0.30/txn | pass-through on revenue |

## Where the money goes (from the code)

1. **Serving traffic — the big one.** Blobs are stored `access: "private"`
   (`src/lib/build.ts`), so every visitor pageview and every image is proxied through a Node
   serverless function (`/api/serve/[subdomain]`, `/api/asset`) rather than served from a
   public CDN. Consequences:
   - Image bytes are **double-billed** on egress (Blob transfer $0.05/GB + Vercel egress
     $0.15/GB after 1 TB).
   - Every image is a **function invocation**, not a static CDN hit.
   - `src/middleware.ts` runs (Node runtime) on **every** request on top of that.
2. **Cron rebuild sweep** (`vercel.json`: `0,15,30,45 * * * *` → 2,880 runs/mo,
   `maxDuration` 300s). Each run polls up to 30 sites against Are.na for change detection and
   rebuilds ≤4. Compute cost is small in absolute terms (~$1–3/mo), **but it wakes Neon every
   15 min**, so the DB rarely scale-to-zeroes. Only paid/published sites are eligible.
3. **Neon** — schema is small (6 models, ~4 migrations), storage <1 GB. Cost is
   **compute-hours kept warm by the cron**, not storage.
4. **Blob storage** — `runBuild` mirrors images to Blob (caps: 35 MB/asset, PDFs ≤15 MB,
   video/audio/3D/archives skipped). A blog is KBs; an image-heavy gallery is tens–hundreds
   of MB. Storage $ is negligible either way ($0.023/GB-mo).
5. **Build compute** — a rebuild fetches the channel, paginates blocks (100/page), downloads
   & re-uploads changed assets in batches of 5. I/O-bound; ~$0.001–0.005 per build.
6. **Fixed/other** — Buttondown (email, optional), Umami (analytics, free-able), Discord
   webhooks (free), Anthropic (admin-only, ~$1).

## Scenarios

Assumptions per **active published site**: ~150 blocks / ~100 images @ 250 KB → ~25 MB stored;
~4 rebuilds/mo; effective ~4 MB egress per pageview (after browser caching). "Effective egress"
folds HTML + uncached images per visit.

| | A — Early | B — Growing | C — Scale |
|---|---|---|---|
| Published sites | 50 | 500 | 5,000 |
| Pageviews/mo | 25k | 375k | 5M |
| Image egress/mo | ~0.1 TB | ~1.5 TB | ~20 TB |
| **Fixed** (Vercel+Neon+email) | $49 | $49 | ~$75 |
| Blob transfer ($0.05/GB) | $5 | $75 | $1,000 |
| Vercel egress (>1 TB @ $0.15) | $0 (under 1 TB) | ~$75 | ~$2,850 |
| Function CPU/mem/invocations | incl. | ~$5 | ~$260 |
| Blob storage | ~$0 | ~$0.30 | ~$3 |
| **Total / mo** | **~$54** | **~$205** | **~$4,240** |
| **Per site / mo** | ~$1.08 | ~$0.41 | ~$0.85 |

Read the per-site number carefully: at low scale you're paying for the **fixed baseline** spread
over few sites; at high scale you're paying for **bandwidth**. Storage and builds never matter.

### The single-viral-site risk

Flat "unlimited sites" plans are exposed to tail traffic. One image-heavy site with 100k
pageviews (~400 GB effective egress) costs **~$40–80/mo in bandwidth alone** under the current
double-billed architecture — more than any reasonable flat Pro price. Pricing must either cap
per-account bandwidth or the architecture must stop double-paying egress (below).

## Cost-reduction levers (in priority order)

1. **Stop double-paying egress — serve from a public CDN.** Either make site output **public
   Blob** (served directly, not proxied through a function) or move generated assets to
   **Cloudflare R2 ($0 egress) + Cloudflare CDN**. This can cut the dominant variable cost by
   ~70–100% at scale and is the change that most expands sustainable pricing. It also removes a
   function invocation per image.
2. **Edge-cache HTML** (ISR / `Cache-Control` on `/api/serve`) so repeat pageviews don't
   re-invoke functions or hit Blob.
3. **Let Neon scale to zero.** Drop cron to every 30–60 min, or do change-detection without a
   warm DB. Reclaims ~$15–20/mo of always-on Neon compute.
4. **Per-account / per-site bandwidth allowance + overage** so viral sites can't turn a flat
   plan into a loss.
5. Storage/build costs need no action — they're rounding error.

## Pricing implications

- **Break-even is a fixed-cost problem at first.** ~$49/mo baseline ⇒ ~5–6 paying users cover
  infrastructure before any per-site cost.
- **Marginal cost of a typical paid user is low** (~$0.50–2/mo) — *unless* they run a
  high-traffic image-heavy site, where the current egress architecture dominates.
- **A flat Pro around $8–12/mo is sustainable at modest scale IF** you either (a) fix the CDN
  architecture (lever #1), or (b) attach a bandwidth allowance (e.g. 50–100 GB/site/mo
  included, overage past that). Without one of those, unlimited-site flat plans carry
  open-ended bandwidth risk.
- **Studio** should sit meaningfully above Pro and/or bundle a larger bandwidth allowance,
  since those sites are the ones the cron actively rebuilds.
- **Free plan (1 site)** marginal cost is pennies/mo — fine to keep as acquisition, but it does
  not contribute to the fixed baseline, so keep the paid conversion in view.

## Sources

- [Vercel pricing](https://vercel.com/pricing) · [Fluid compute usage & pricing](https://vercel.com/docs/functions/usage-and-pricing)
- [Vercel Blob usage & pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing)
- [Neon pricing](https://neon.com/pricing)
