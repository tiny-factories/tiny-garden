import { describe, expect, it, vi } from "vitest";
import type { ArenaBlock, ArenaChannel } from "./arena";

vi.mock("./db", () => ({ prisma: {} }));
vi.mock("@vercel/blob", () => ({ put: vi.fn() }));

const { arenaChannelToSiteDataChannel, channelBlocksForTemplate } = await import("./build");

function block(over: Partial<ArenaBlock> & Record<string, unknown>): ArenaBlock {
  return {
    id: 1,
    title: "",
    description: null,
    content: null,
    content_html: null,
    image: null,
    source: null,
    embed: null,
    attachment: null,
    position: 0,
    comment_count: 0,
    created_at: "2024-01-01T00:00:00.000Z",
    updated_at: "2024-01-01T00:00:00.000Z",
    ...over,
  } as ArenaBlock;
}

const one = (b: ArenaBlock) => channelBlocksForTemplate([b])[0]!;

describe("channelBlocksForTemplate", () => {
  it("maps v2 class and v3 type names to template types", () => {
    expect(one(block({ class: "Image" })).type).toBe("image");
    expect(one(block({ type: "Text" })).type).toBe("text");
    expect(one(block({ type: "Embed" })).type).toBe("media");
    expect(one(block({ type: "link" })).type).toBe("link");
    expect(one(block({ type: "Attachment" })).type).toBe("attachment");
  });

  it("flattens v3 MarkdownContent descriptions (the [object Object] bug)", () => {
    const b = one(block({ description: { plain: "A note", markdown: "A *note*" } }));
    expect(b.description).toBe("A note");
  });

  it("reads text content from v3 MarkdownContent objects", () => {
    const html = "<p>Hello <em>there</em></p>";
    const fromContent = one(block({ type: "Text", content: { html, markdown: "x", plain: "x" } }));
    expect(fromContent.content).toBe(html);
    const fromContentHtml = one(block({ type: "Text", content_html: { html, markdown: "x", plain: "x" } }));
    expect(fromContentHtml.content).toBe(html);
    expect(fromContentHtml.content).not.toContain("[object Object]");
  });

  it("reads v2 image urls and v3 image src", () => {
    const v2 = one(
      block({
        class: "Image",
        image: {
          original: { url: "o.jpg" },
          large: { url: "l.jpg" },
          square: { url: "s.jpg" },
          display: { url: "d.jpg" },
        },
      })
    );
    expect(v2.image?.original).toBe("o.jpg");
    expect(v2.image?.large).toBe("l.jpg");

    const v3 = one(
      block({
        type: "Image",
        image: { src: "orig.jpg", large: { src: "big.jpg" }, medium: { src: "med.jpg" }, width: 800, height: 600 } as never,
      })
    );
    expect(v3.image?.original).toBe("orig.jpg");
    expect(v3.image?.display).toBe("med.jpg");
    expect(v3.image?.width).toBe(800);
    expect(v3.image?.height).toBe(600);
  });

  it("builds link fields from source", () => {
    const b = one(
      block({
        type: "Link",
        title: "Fallback",
        source: { url: "https://x.test", title: "", description: "d", provider: { name: "X" } },
      })
    );
    expect(b.link).toMatchObject({ url: "https://x.test", title: "Fallback", provider: "X" });
    expect(b.source_url).toBe("https://x.test");
  });

  it.each([
    ["application/pdf", "a.pdf", "pdf", "PDF"],
    ["video/mp4", "a.mp4", "video", "Video"],
    ["", "song.mp3", "audio", "Audio"],
    ["", "model.glb", "model", "3D Model"],
    ["image/gif", "a.gif", "gif", "GIF"],
    ["", "notes.md", "text", "Document"],
    ["application/zip", "a.zip", "archive", "Archive"],
    ["application/x-unknown", "a.bin", "other", "File"],
  ])("classifies %s / %s as %s", (contentType, fileName, kind, label) => {
    const b = one(
      block({
        type: "Attachment",
        attachment: { url: `https://f.test/${fileName}?x=1`, file_name: fileName, file_size: 10, content_type: contentType },
      })
    );
    expect(b.attachment?.kind).toBe(kind);
    expect(b.attachment?.kind_label).toBe(label);
    expect(b.attachment?.extension).toBe(fileName.split(".").pop());
  });

  it("drops the reserved styles.css block", () => {
    const blocks = channelBlocksForTemplate([
      block({ id: 1, type: "Text", title: "styles.css", content: "body{}" }),
      block({ id: 2, type: "Text", title: "Kept" }),
    ]);
    expect(blocks.map((b) => b.id)).toEqual([2]);
  });
});

describe("arenaChannelToSiteDataChannel", () => {
  const base: ArenaChannel = {
    id: 1,
    title: "T",
    slug: "t",
    description: { plain: "About", markdown: "About" },
    length: 0,
    counts: { contents: 7 },
    created_at: "",
    updated_at: "",
  };
  it("prefers v3 owner fields and flattens the description", () => {
    const c = arenaChannelToSiteDataChannel({
      ...base,
      owner: { id: 1, slug: "ada", name: "Ada", avatar: "a.png" },
    });
    expect(c.description).toBe("About");
    expect(c.user).toEqual({ name: "Ada", slug: "ada", avatar_url: "a.png" });
    expect(c.length).toBe(7);
  });
  it("falls back to v2 user fields", () => {
    const c = arenaChannelToSiteDataChannel({
      ...base,
      description: "plain",
      user: { id: 1, slug: "bo", full_name: "Bo", avatar_image: { display: "b.png" } },
    });
    expect(c.user).toEqual({ name: "Bo", slug: "bo", avatar_url: "b.png" });
    expect(c.description).toBe("plain");
  });
});
