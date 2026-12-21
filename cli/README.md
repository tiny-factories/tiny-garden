# tiny.garden CLI (`tg`)

Customer CLI for creating and managing tiny.garden sites from terminal — and for
building channels into static sites locally with `tg export` (the self-hosted tier).

## Install

### From npm (target public install)

```bash
npm install -g @tiny-garden/cli
tg --help
```

### From this repository (development)

```bash
npm --prefix cli install
npm --prefix cli run build
node cli/dist/index.js --help
```

## Self-hosted: `tg export`

Build any Are.na channel into a self-contained static site on your own machine.
No tiny.garden account, no server, no database — just an Are.na personal access
token. This is the free self-hosted tier: unlimited sites, hosted wherever you like.

1. Create a personal access token at [dev.are.na](https://dev.are.na) (no OAuth
   application needed — the token under "Your applications" works).
2. Export a channel:

```bash
export ARENA_TOKEN=your-token   # or pass --token
tg export --channel my-channel --template blog --out ./my-site
```

3. Deploy the folder anywhere: Netlify drop, GitHub Pages, Cloudflare Pages,
   `python -m http.server`, or your own nginx.

Options:

```
--template <slug>       Template (default: blog). Any template shipped with the CLI.
--out <dir>             Output directory (default: ./<channel-slug>)
--assets download       Download images/files into out/assets/ and rewrite URLs
                        so the export is durable (default).
--assets hotlink        Keep Are.na CDN URLs instead of downloading.
--bg/--text/--accent/--border <hex>   Theme colors.
--heading/--body <font> Theme fonts (same slugs as the dashboard).
--url <site-url>        Canonical URL exposed to templates as site.url (optional).
--no-attribution        Omit the "made with tiny.garden" footer.
--templates-dir <path>  Use a custom templates directory (or TG_TEMPLATES_DIR).
```

A `styles.css` text block in the channel is applied as custom CSS, exactly like
hosted builds. Rebuild any time by re-running the same command; pair it with
cron or a GitHub Action for automatic rebuilds.

## Auth

Generate a token from your tiny.garden account, then:

```bash
tg auth login --token tg_pat_...
```

Verify:

```bash
tg auth whoami
```

## Common commands

Create a site:

```bash
tg new --wait
```

Search sites:

```bash
tg search notes --scope all
```

Edit site CSS:

```bash
tg site css edit my-subdomain
```

Set theme values directly:

```bash
tg site theme set my-subdomain --bg "#101010" --text "#f5f5f5" --accent "#78ffd6"
```

Refresh and wait:

```bash
tg site refresh my-subdomain --wait
```

Backup hosted HTML:

```bash
tg site backup my-subdomain --out ~/Sites/my-site --mode html
```

Mirror HTML and assets:

```bash
tg site backup my-subdomain --out ~/Sites/my-site --mode mirror
```

## Releases

What changed in each version: [CHANGELOG.md](CHANGELOG.md).

Publishing:

- Package is configured for public publishing (`access: public`).
- `prepublishOnly` compiles TypeScript before publish.
- Published files are restricted via the `files` allowlist and `.npmignore`.
