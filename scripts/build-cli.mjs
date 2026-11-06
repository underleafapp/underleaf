import { build } from "esbuild"
import { mkdir, rm, cp, writeFile, chmod, access } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ensureTypstWebFonts } from "./typst-web-fonts.mjs"

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const output = path.join(root, "dist-cli")
const external = [
  "@myriaddreamin/typst-ts-web-compiler", "@napi-rs/canvas", "@napi-rs/keyring",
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
// The local editor (`underleaf open`) serves the website build from this
// machine. Fonts are already shipped above, so they are not copied twice.
const editorBuild = path.join(root, "dist")
const hasEditor = await access(path.join(editorBuild, "index.html")).then(() => true, () => false)
if (hasEditor) {
  await cp(editorBuild, path.join(output, "assets/editor"), {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => !["fonts", "bundle-stats.json"].includes(path.relative(editorBuild, source).split(path.sep)[0]) && !source.endsWith(".map"),
  })
  // The PDF preview's compiler, so the local editor never needs a CDN.
  const engine = path.join(root, "node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm")
  await mkdir(path.join(output, "assets/editor/engine"), { recursive: true })
  await cp(engine, path.join(output, "assets/editor/engine/typst_ts_web_compiler_bg.wasm"))
} else if (process.env.UNDERLEAF_REQUIRE_EDITOR === "1") {
  throw new Error("The web editor build is missing. Run `bun run build` before packaging the CLI.")
} else {
  process.stderr.write("Warning: no web editor build in dist/; `underleaf open` will be unavailable. Run `bun run build` first.\n")
}
// Typst's default text fonts: the CLI's compiler and the editor preview both
// use them, and the website loads them from a CDN.
const typstFonts = await ensureTypstWebFonts(path.join(root, ".cli-runtime-cache"))
await cp(typstFonts, path.join(output, "assets/editor/typst-assets"), { recursive: true })
await writeFile(path.join(output, "package.json"), JSON.stringify({ type: "module", private: true, engines: { node: ">=24" } }, null, 2))
await chmod(path.join(output, "main.js"), 0o755)
process.stdout.write(`Built CLI and isolated workers in ${output}\n`)
