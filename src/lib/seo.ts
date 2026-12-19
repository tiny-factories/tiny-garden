import type { Metadata } from "next";

export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://tiny.garden").replace(/\/$/, "");

export const SITE_DESCRIPTION =
  "Turn any Are.na channel into a website. Pick a template, publish to a free tiny.garden subdomain or your own domain, and it stays in sync as your channel grows.";

/** Paths that should never be indexed (also enforced by robots.txt + X-Robots-Tag in src/proxy.ts). */
export const NOINDEX_PATH = /^\/(sites|site|account|admin|login|api)(\/|$)/;

function ogImage(title: string, description: string): string {
  const q = new URLSearchParams({ title, description });
  return `/api/og?${q.toString()}`;
}

/** Per-page metadata with canonical URL and a page-specific OG image. */
export function pageMetadata(opts: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const image = ogImage(opts.title, opts.description);
  return {
    title: opts.title,
    description: opts.description,
    alternates: { canonical: opts.path },
    openGraph: {
      title: opts.title,
      description: opts.description,
      url: opts.path,
      images: [{ url: image, width: 1200, height: 630 }],
    },
    twitter: { title: opts.title, description: opts.description, images: [image] },
  };
}
