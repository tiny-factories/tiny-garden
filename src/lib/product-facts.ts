/**
 * Plain-language product facts shared by /docs (How it works + FAQ), JSON-LD and /llms.txt.
 * Keep these true to the code: plan gating lives in src/app/api/sites/[id]/domain/route.ts
 * (custom domains) and src/app/api/cron/rebuild/route.ts (automatic rebuilds).
 */

export const PRODUCT_NAME = "tiny.garden";

export const PRODUCT_SUMMARY =
  "tiny.garden turns Are.na channels into websites. Log in with Are.na, pick a channel and a template, and tiny.garden publishes it as a static site on a free tiny.garden subdomain or your own domain. Add blocks on Are.na and the site rebuilds to match.";

export const SAME_AS = [
  "https://www.are.na/tiny-factories/channels",
  "https://github.com/tiny-factories/tiny-garden",
];

export const HOW_IT_WORKS: { title: string; body: string }[] = [
  {
    title: "Log in with Are.na",
    body: "Sign in with your Are.na account (OAuth). tiny.garden reads your channels to build sites from them.",
  },
  {
    title: "Pick a channel",
    body: "Choose any channel. Its blocks (images, text, links, embeds and attachments) become the content of the site.",
  },
  {
    title: "Choose a template",
    body: "Pick a layout such as blog, gallery, portfolio, timeline or link-in-bio. You can switch templates later without losing anything.",
  },
  {
    title: "Publish",
    body: "Pick a subdomain and the site goes live at your-name.tiny.garden. Paid plans can also connect a custom domain.",
  },
  {
    title: "Keep adding to Are.na",
    body: "Rebuild from the dashboard at any time. On paid plans, sites rebuild automatically when the channel changes.",
  },
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: "How do I turn an Are.na channel into a website?",
    a: "Log in to tiny.garden with your Are.na account, click New site, pick a channel, choose a template and a subdomain, and publish. The site is live at your-subdomain.tiny.garden right away.",
  },
  {
    q: "Is tiny.garden free?",
    a: "Yes, there is a free plan. Optional pay-what-you-can plans add automatic rebuilds, custom domains and higher site limits.",
  },
  {
    q: "How does my site stay up to date with my channel?",
    a: "Click Rebuild in the dashboard whenever you like. On paid plans, tiny.garden checks your channel regularly and rebuilds the site when it changes.",
  },
  {
    q: "Can I use my own domain?",
    a: "Yes, on paid plans. Add the domain in your site's settings, then add the DNS records tiny.garden shows you, including a TXT record that proves you own the domain.",
  },
  {
    q: "Can I change how my site looks?",
    a: "Pick theme colours and fonts in the dashboard, write custom CSS, or add a Text block titled styles.css to your Are.na channel and tiny.garden will apply it.",
  },
  {
    q: "Which Are.na block types are supported?",
    a: "Image, text, link, media (embeds) and attachment blocks. Each template decides how to lay them out; the block reference on this page has the details.",
  },
  {
    q: "Is there a command-line tool?",
    a: "Yes. The tiny-garden CLI can search your channels, create sites and trigger rebuilds from a terminal. See the CLI page.",
  },
];
