import { build } from "esbuild";
import { cp, rm } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Bundle the CLI together with the shared build core (../src/lib) and its
// dependencies (handlebars) so the published package is self-contained.
await build({
  entryPoints: [path.join(here, "src", "index.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: path.join(here, "dist", "index.js"),
  banner: {
    js: "import { createRequire as __tgCreateRequire } from 'module'; const require = __tgCreateRequire(import.meta.url);",
  },
});

// Vendor templates into the package so `tg export` works outside the repo.
const templatesSrc = path.join(here, "..", "templates");
const templatesDest = path.join(here, "templates");
await rm(templatesDest, { recursive: true, force: true });
await cp(templatesSrc, templatesDest, { recursive: true });

console.log("Built dist/index.js and vendored templates/.");
