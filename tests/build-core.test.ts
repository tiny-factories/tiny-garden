import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { buildStaticSite } from "../src/lib/build-core";
import { MOCK_SITE_DATA } from "../src/lib/mock-data";

/**
 * Golden-file tests for the build core: fixed inputs → byte-identical HTML.
 * Regenerate after intentional output changes with:
 *   UPDATE_GOLDEN=1 npm test
 * then review the tests/golden/ diff like any other code change.
 */

const GOLDEN_DIR = path.resolve("tests/golden");
const UPDATE = process.env.UPDATE_GOLDEN === "1";

/** Templates exercising distinct core paths: block partial, child pages, tag registry, bento helpers. */
const GOLDEN_TEMPLATES = ["blog", "directory", "feature-requests", "photography"];

function goldenInput(template: string) {
  return {
    channel: MOCK_SITE_DATA.channel,
    blocks: MOCK_SITE_DATA.blocks,
    template,
    subdomain: "golden",
    siteUrl: "https://golden.tiny.garden",
    themeColors: JSON.stringify({
      background: "#fffdf5",
      text: "#222222",
      accent: "#2f6f4f",
      border: "#e0ddd0",
    }),
    iconSeed: 42,
    builtAt: "2026-01-01T00:00:00.000Z",
  };
}

for (const template of GOLDEN_TEMPLATES) {
  test(`golden output: ${template}`, async () => {
    const { files } = await buildStaticSite(goldenInput(template));
    const dir = path.join(GOLDEN_DIR, template);

    if (UPDATE) {
      await fs.rm(dir, { recursive: true, force: true });
      await fs.mkdir(dir, { recursive: true });
      for (const [filename, html] of files) {
        await fs.writeFile(path.join(dir, filename), html);
      }
      return;
    }

    const expectedFiles = (await fs.readdir(dir)).sort();
    assert.deepEqual(
      [...files.keys()].sort(),
      expectedFiles,
      `emitted file list changed for ${template}`
    );
    for (const filename of expectedFiles) {
      const expected = await fs.readFile(path.join(dir, filename), "utf-8");
      assert.equal(
        files.get(filename),
        expected,
        `${template}/${filename} drifted from golden output`
      );
    }
  });
}

test("directory template emits a child page per block", async () => {
  const { files } = await buildStaticSite(goldenInput("directory"));
  for (const block of MOCK_SITE_DATA.blocks) {
    assert.ok(
      files.has(`block-${block.id}.html`),
      `missing child page for block ${block.id}`
    );
  }
  assert.ok(files.has("index.html"));
});

test("attribution footer is on by default and removable", async () => {
  const withFooter = await buildStaticSite(goldenInput("blog"));
  assert.match(withFooter.files.get("index.html")!, /made with tiny\.garden/);

  const withoutFooter = await buildStaticSite({
    ...goldenInput("blog"),
    attribution: { enabled: false },
  });
  assert.doesNotMatch(
    withoutFooter.files.get("index.html")!,
    /made with tiny\.garden/
  );
});

test("assetMap rewrites source URLs in every emitted page", async () => {
  const imageUrl = MOCK_SITE_DATA.blocks.find((b) => b.image)?.image?.display;
  assert.ok(imageUrl, "mock data must include an image block");
  const assetMap = new Map([[imageUrl!, "assets/local-copy.jpg"]]);

  const { files } = await buildStaticSite({
    ...goldenInput("directory"),
    assetMap,
  });
  for (const [filename, html] of files) {
    assert.ok(
      !html.includes(imageUrl!),
      `${filename} still references the original asset URL`
    );
  }
  assert.match(files.get("index.html")!, /assets\/local-copy\.jpg/);
});

test("assetMap rewrites Handlebars-escaped URLs (Are.na `=` padding)", async () => {
  const block = MOCK_SITE_DATA.blocks.find((b) => b.image);
  assert.ok(block?.image, "mock data must include an image block");
  const paddedUrl = "https://images.are.na/eyJidWNrZXQi==?width=1200";
  const patched = {
    ...block!,
    image: {
      ...block!.image!,
      display: paddedUrl,
      original: paddedUrl,
      large: paddedUrl,
      square: paddedUrl,
    },
  };
  const blocks = MOCK_SITE_DATA.blocks.map((b) => (b === block ? patched : b));

  const { files } = await buildStaticSite({
    ...goldenInput("blog"),
    blocks,
    assetMap: new Map([[paddedUrl, "assets/padded.jpg"]]),
  });
  const html = files.get("index.html")!;
  assert.ok(!html.includes("images.are.na"), "escaped URL variant not rewritten");
  assert.match(html, /assets\/padded\.jpg/);
});

test("unknown template slugs are rejected", async () => {
  await assert.rejects(
    buildStaticSite(goldenInput("../../../etc")),
    /Unknown template/
  );
});
