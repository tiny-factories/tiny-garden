# Changelog

All notable changes to `@tiny-garden/cli` (the `tg` command). The tiny.garden website has its own changelog at <https://changelog.tiny.garden>.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0]: first release (not yet published to npm)

### Added
- `tg auth login --token tg_pat_…` and `tg auth whoami`, using API tokens created in your tiny.garden account settings.
- `tg new` to create a site from a channel, with `--wait` to follow the first build.
- `tg search <query>` to find channels (`--scope all` to include channels you follow).
- `tg site refresh <subdomain>` to rebuild a site, with `--wait`.
- `tg site css edit <subdomain>` to edit a site's custom CSS in your editor.
- `tg site theme set <subdomain>` to set colours (`--bg`, `--text`, `--accent`, `--border`) and fonts (`--heading`, `--body`) from the terminal.
- `tg site backup <subdomain> --out <dir>` to download a site, as plain HTML (`--mode html`) or a full mirror with assets (`--mode mirror`).
- `tg export --channel <slug> --template <name> --out <dir>` to build a site entirely on your machine with just an Are.na personal access token, no tiny.garden account needed. Templates ship inside the package.
