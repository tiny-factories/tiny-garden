/** Block-type and per-template reference shown on /docs and in /llms-full.txt. */

export const DOCS_BLOCK_TYPES = [
  {
    type: "image",
    arena: "Image",
    fields:
      "title, description, image sizes (display for most layouts, original where noted)",
  },
  {
    type: "text",
    arena: "Text",
    fields: "title, description, content (the formatted text from Are.na)",
  },
  {
    type: "link",
    arena: "Link",
    fields:
      "link.url, link.title, link.description, link.thumbnail (often from preview image)",
  },
  {
    type: "media",
    arena: "Media, Embed",
    fields:
      "embed.html (iframe or embed markup), title, description — both Are.na Media and Embed blocks become this type",
  },
  {
    type: "attachment",
    arena: "Attachment",
    fields:
      "attachment.url, file_name, display_name, alt_text, attachment.kind, attachment.extension, attachment.preview_url, attachment.has_visual_preview",
  },
] as const;

export const DOCS_TEMPLATES: {
  id: string;
  name: string;
  summary: string;
  notes: string[];
}[] = [
  {
    id: "blog",
    name: "Blog",
    summary: "One article-style card per block, with headings and lead copy where the template supports it.",
    notes: [
      "Image: display size, title, description.",
      "Text: optional title, HTML body, optional description below.",
      "Link: optional thumbnail, link title and description inside one clickable card.",
      "Media: embed, optional title and description.",
      "Attachment: supports richer previews by file type (image/GIF, video, PDF); model and unknown files fall back to label + download.",
    ],
  },
  {
    id: "portfolio",
    name: "Portfolio",
    summary: "Sparse, gallery-oriented layout; favors large imagery.",
    notes: [
      "Image: original-resolution URL, caption from block title only.",
      "Text: HTML body only (no separate title line in the partial).",
      "Link: thumbnail, title, and description in a horizontal card.",
      "Media: embed only.",
      "Attachment: preview image/video/PDF when possible, title/description-aware label fallback.",
    ],
  },
  {
    id: "feed",
    name: "Feed",
    summary: "Tight tiles; block title appears as a shared caption when set.",
    notes: [
      "Image: display size.",
      "Text: HTML body.",
      "Link: optional thumbnail and link title; block title (if any) is shown as caption for every block type at the bottom of the tile.",
      "Media: embed.",
      "Attachment: preview + title/description-aware label (fallback to file name), with file-type awareness.",
    ],
  },
  {
    id: "gallery",
    name: "Gallery",
    summary:
      "Masonry-style column grid of thumbnails; each block opens in a full-screen dialog with image (or embed) and description, similar to a museum wall label.",
    notes: [
      "Image: display in the grid; large (or display) image in the dialog; block title and description; date and Are.na link.",
      "Text: compact “Text” tile; dialog shows title, optional description, and full HTML body.",
      "Link: thumbnail or title fallback in the grid; dialog shows image, link title, descriptions, and an “Open link” action.",
      "Media: scaled embed in the grid; full embed plus title, description, and source link in the dialog.",
      "Attachment: preview image/video/PDF or display label in the grid; dialog includes download and file-type fallback behavior.",
      "Uses the native HTML dialog element and loads copy from each block’s template fragment (no extra network request).",
    ],
  },
  {
    id: "slideshow",
    name: "Slideshow",
    summary: "Each block is one full slide.",
    notes: [
      "Image: original URL, caption from block title.",
      "Text: centered HTML.",
      "Link: uses block preview image (image.display) when available, not always the same as link.thumbnail; caption links out with link title.",
      "Media: full-slide embed.",
      "Attachment: preview + download control, including video and PDF when available.",
    ],
  },
  {
    id: "blank",
    name: "Blank",
    summary: "Minimal markup — useful as a starting point for custom CSS.",
    notes: [
      "Image: display size.",
      "Text: raw HTML.",
      "Link: plain anchor with link title.",
      "Media: raw embed HTML.",
      "Attachment: optional preview + title/description-aware file link; model/archive files show safe fallback.",
    ],
  },
  {
    id: "timeline",
    name: "Timeline",
    summary: "Vertical timeline with clean UTC date/time labels on each entry.",
    notes: [
      "Same broad pattern as Blog: image / text / link card / media / attachment, with dates rendered as YYYY-MM-DD HH:mm (24-hour UTC) at the top of each entry.",
      "Link: card with thumbnail, link title, and link description.",
    ],
  },
  {
    id: "document",
    name: "Document",
    summary: "Long-form reading; figures link to the full-size image.",
    notes: [
      "Text: optional title, then HTML body.",
      "Image: optional title, figure linking to image.original, figcaption from block description.",
      "Link: optional block title, then card with thumbnail, link title, description, and visible URL.",
      "Media: optional title, embed.",
      "Attachment: optional title, preview image/video/PDF, download row.",
    ],
  },
  {
    id: "directory",
    name: "Directory",
    summary:
      "One continuous list with search and sorting. Every block that isn't a link gets its own page on your site.",
    notes: [
      "Each block is one row. Link blocks open their website (an arrow marks links that leave Are.na); every other block opens its own page with the full content and a “View on Are.na” link.",
      "Hover a row for a large preview: images and link thumbnails, a text excerpt for Text blocks, a small viewer for PDFs, or a type label when there's nothing to show.",
      "Search filters the list as you type. Sort A–Z (your channel's order), Z–A, newest first or oldest first.",
    ],
  },
  {
    id: "homepage",
    name: "Homepage",
    summary: "Landing page: hero, link list, then supporting blocks.",
    notes: [
      "All Link blocks render in the hero as a simple text list (link title or URL). They are not repeated in the section below.",
      "The first Image block is used as the full-viewport hero background (via original URL when available) and is hidden from the content list below.",
      "Below the fold, the block partial covers image, text, media, and attachment only (same shapes as other templates, without link).",
    ],
  },
  {
    id: "campaign",
    name: "Campaign",
    summary: "Marketing sections with strong titles and descriptions.",
    notes: [
      "Image: display with data attribute for full original; title and description.",
      "Text: title and HTML body.",
      "Link: card with thumbnail, link title, link description.",
      "Media: title, embed.",
      "Attachment: preview + download, with richer previews for video/PDF/image attachments.",
    ],
  },
  {
    id: "presentation",
    name: "Presentation",
    summary: "Slide deck: one block per slide.",
    notes: [
      "Image: original in a figure, optional figcaption from title.",
      "Text: HTML on a slide.",
      "Link: card with image.display, link title, and URL line.",
      "Media: centered embed.",
      "Attachment: constrained preview for image/video/PDF + large download control.",
    ],
  },
  {
    id: "feature-requests",
    name: "Feature Requests",
    summary:
      "Registry rows link to static child pages (block-{id}.html) with full content; each page links to Are.na. Comment count is votes.",
    notes: [
      "Tags: put labels in square brackets in titles or descriptions, e.g. `[Navigation]` `[in progress]` `[done]`. The build finds bracket labels that recur across the channel (or that you list in the channel description) and turns them into filter chips; each row’s category column is the first non-status bracket, and status comes from the first status-like bracket (`[in progress]`, `[done]`, …), a `Status:` line, or comment count.",
      "Image: title, description, and thumbnail image.",
      "Text: title plus HTML body, or description if there is no body.",
      "Link: prefers block title/description, falls back to link title/description; the card links to the child page (open the outbound link on the detail page).",
      "Media: title and description on the index row; embed HTML appears on the child page.",
      "Attachment: preview when available, title/description-aware label, description.",
    ],
  },
  {
    id: "case-study",
    name: "Case Study",
    summary: "A project story told in numbered sections, one per block (01, 02, 03…).",
    notes: [
      "Each section is labelled with its number and block type, so the order of your channel becomes the order of the story.",
      "Image: figure with title and description below it.",
      "Text: optional title and the full text.",
      "Link: card with thumbnail, title, description and the site it comes from.",
      "Media: optional title, the embed, then the description.",
      "Attachment: preview when there is one, a video player for videos, and a download button.",
    ],
  },
  {
    id: "custom",
    name: "Custom",
    summary:
      "The Blog layout, styled by an AI theme. You describe the look in New site; tiny.garden generates colours, fonts and layout CSS for it.",
    notes: [
      "Blocks render exactly as in Blog; only the styling changes.",
      "Download the theme as a file to edit it yourself (or with your own AI tools), then upload it again.",
      "A Text block titled styles.css in your channel is still applied on top.",
    ],
  },
  {
    id: "event",
    name: "Event",
    summary: "An agenda: every block is a row with its date on the left and the content on the right.",
    notes: [
      "The date shown is when the block was added to Are.na, so add blocks in the order of your programme.",
      "Image: figure with title and description.",
      "Text: optional title and the full text. Good for session descriptions.",
      "Link: card with thumbnail, title and description. Use these for tickets, registration or venue links.",
      "Media: optional title, embed and description.",
      "Attachment: preview, video player for videos, and a download button. Good for schedules and PDFs.",
    ],
  },
  {
    id: "finder",
    name: "Finder",
    summary: "Your channel as a desktop file browser, filling the whole window.",
    notes: [
      "Switch between Icons, List and Columns. Columns adds a preview pane on the right.",
      "Search filters the files as you type.",
      "Images and link thumbnails become icons; other blocks show their file type.",
      "Click an item to show the full block (image, text, link, embed or attachment). Double-click opens the original: the link's website, the file itself, or the block on Are.na.",
    ],
  },
  {
    id: "library",
    name: "Library",
    summary: "A catalogue: one row per block with a thumbnail, title, type and date. Open a row to read the entry.",
    notes: [
      "Rows show the block title, or the link title, or “Untitled”. Attachments show their file type (PDF, Video…).",
      "Thumbnails come from the image, link preview or attachment preview, when there is one.",
      "Opening a row expands the full block in place: image with caption, text, link card, embed, or attachment with download.",
    ],
  },
  {
    id: "link-in-bio",
    name: "Link in Bio",
    summary: "A mobile-first profile page: your avatar, channel title and description, then your links.",
    notes: [
      "All Link blocks appear first as a stack of buttons, in channel order.",
      "Everything else (images, text, embeds and attachments) follows below the links.",
      "Attachments get a download button, so it works for press kits and resources too.",
    ],
  },
  {
    id: "map",
    name: "Map / Places",
    summary: "A numbered list of places with a small world map above it.",
    notes: [
      "To pin a block, put coordinates in its title or description, as latitude, longitude (for example 51.5, -0.12).",
      "Clicking a pin scrolls to that place in the list. Blocks without coordinates stay in the list without a pin.",
      "Each place renders like the other templates: image, text, link card, embed or attachment.",
    ],
  },
  {
    id: "photography",
    name: "Photography Story",
    summary: "A dark, cinematic photo grid. Images lead; text and links become breaks in the story.",
    notes: [
      "Image: placed in a 12-column masonry grid, sized by its proportions. A film-style caption shows the title, description and its number in the sequence.",
      "Click any photo for a full-screen viewer with the same caption.",
      "Text: a full-width narrative break between photos.",
      "Link: a captioned card with the link title, description and address.",
      "Media and attachments: shown inline in the grid.",
    ],
  },
];
