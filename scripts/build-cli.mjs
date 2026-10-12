import { build } from "esbuild"
import { mkdir, rm, cp, writeFile, chmod } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const output = path.join(root, "dist-cli")
const external = [
  "@myriaddreamin/typst-ts-node-compiler", "@napi-rs/canvas", "@napi-rs/keyring",
  "pdfjs-dist", "playwright", "mermaid", "tesseract.js", "@tesseract.js-data/eng",
  "sharp", "heic-decode", "libheif-js", "ws",
  "esbuild",
]
await rm(output, { recursive: true, force: true })
await mkdir(output, { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: {
    main: "packages/cli/src/bin.ts",
    "compiler-worker": "packages/runtime-node/src/render/compiler-worker.ts",
    "docx-worker": "packages/runtime-node/src/import/docx-worker.ts",
    "pdf-worker": "packages/runtime-node/src/import/pdf-worker.ts",
    "html-worker": "packages/runtime-node/src/import/html-worker.ts",
    "image-worker": "packages/runtime-node/src/import/image-worker.ts",
    "job-worker": "packages/runtime-node/src/jobs/job-worker.ts",
  },
  outdir: output,
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node24",
  sourcemap: true,
  metafile: true,
  external,
  // Bundled CommonJS libraries still need Node's require for built-in modules.
  banner: { js: 'import { createRequire as __underleafCreateRequire } from "node:module"; const require = __underleafCreateRequire(import.meta.url);' },
  tsconfig: path.join(root, "tsconfig.json"),
}).then(async result => {
  await writeFile(path.join(output, "bundle-manifest.json"), JSON.stringify(result.metafile, null, 2))
})
await cp(path.join(root, "public/fonts"), path.join(output, "assets/fonts"), { recursive: true, verbatimSymlinks: true })
await writeFile(path.join(output, "package.json"), JSON.stringify({ type: "module", private: true, engines: { node: ">=24" } }, null, 2))
await chmod(path.join(output, "main.js"), 0o755)
process.stdout.write(`Built CLI and isolated workers in ${output}\n`)
