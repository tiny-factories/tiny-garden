# Self-hosting tiny.garden

The self-hosted tier is free and has no site limit: you run the build yourself
and host the output anywhere. Today this works through the CLI's local export;
a full self-hosted web instance (dashboard + auto-rebuilds behind a
`SELF_HOSTED=1` flag) is planned — see `docs/self-hosting-plan.md` (Phase 2).

## What you need

- Node 20+
- An Are.na account and a **personal access token** from
  [dev.are.na](https://dev.are.na). No OAuth application, no tiny.garden
  account, no database, no Stripe.

## Build a site

```bash
npm install -g @tiny-garden/cli   # or, in this repo: npm --prefix cli install && npm --prefix cli run build

export ARENA_TOKEN=your-token
tg export --channel my-channel --template blog --out ./my-site
```

The output folder is a complete static site: `index.html` (plus one page per
block for templates like `directory`), with images and small files downloaded
into `assets/` and rewritten to relative paths, so the export keeps working even
if Are.na URLs change. CSS and the favicon are inlined — there is nothing else
to configure.

All templates in `templates/` ship inside the CLI package. Theme flags
(`--bg`, `--text`, `--accent`, `--border`, `--heading`, `--body`) mirror the
dashboard theme options, and a `styles.css` text block in the channel is applied
as custom CSS, same as hosted builds.

## Host it

Any static host works:

- **Netlify** — drag the folder onto app.netlify.com/drop
- **GitHub Pages** — commit the folder to a `gh-pages` branch
- **Cloudflare Pages**, **Vercel** — point at the folder as a static project
- **Your own server** — `rsync` it behind nginx/Caddy

## Keep it fresh

Re-running `tg export` rebuilds from the current channel contents. For automatic
rebuilds, schedule it:

```cron
# crontab: rebuild nightly at 04:10
10 4 * * * ARENA_TOKEN=… tg export --channel my-channel --out /var/www/my-site
```

Or use a GitHub Action that exports and pushes to Pages on a schedule — this is
self-hosted cron with zero servers.

## Notes

- Exports include a small "made with tiny.garden" footer by default;
  `--no-attribution` removes it.
- Large attachments (video/audio/archives, PDFs over 15 MB) are not downloaded
  and stay linked to Are.na — the same policy as hosted builds.
- The build engine is the same `src/lib/build-core.ts` the hosted product uses,
  bundled into the CLI at build time (`cli/build.mjs`), so templates and output
  match hosted sites exactly.
