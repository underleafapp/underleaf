// Build the Underleaf CLI as one self-contained executable with `bun build --compile`.
//
//   bun scripts/build-cli-binary.mjs [--outfile path] [--target bun-darwin-arm64] [--version 1.2.3] [--sourcemap]
//
// The executable embeds the Bun runtime, the CLI and MCP server, every worker
// (it re-executes itself in a worker role), the host's native addons (canvas,
// keychain, sharp), the Paged.js bundle and the font catalog.
// Native addons are taken from the installed `node_modules`, so build on the
// platform you ship for; a cross-compile `--target` only works when that
// platform's native packages are installed too.
import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { constants as zlib, gzipSync } from "node:zlib"

if (typeof Bun === "undefined") throw new Error("Run this script with Bun: bun scripts/build-cli-binary.mjs")

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
const { values } = parseArgs({
  options: {
    outfile: { type: "string" },
    target: { type: "string" },
    version: { type: "string" },
    // Embed sourcemaps for readable stack traces; they add about 18 MB (15 MB gzipped).
    sourcemap: { type: "boolean", default: false },
  },
})
const target = values.target ?? `bun-${process.platform}-${process.arch}`
const executable = target.includes("windows") ? "underleaf.exe" : "underleaf"
const outfile = path.resolve(values.outfile ?? path.join(root, "dist-cli-binary", executable))
const work = path.join(root, ".cli-binary")
const fontsRoot = path.join(root, "public/fonts")
const [, targetOs, targetCpu, targetLibc = "glibc"] = target.split("-")
const nodeOs = targetOs === "windows" ? "win32" : targetOs
// The npm package that carries this executable, as named in npm/underleaf/platforms.json
// (see scripts/npm-cli-packages.mjs); `underleaf update` downloads the next version of it.
const { PLATFORMS } = JSON.parse(await readFile(path.join(root, "npm/underleaf/platforms.json"), "utf8"))
const npmPackage = PLATFORMS.find(platform => platform.os === nodeOs && platform.cpu === targetCpu && (platform.libc ?? "glibc") === targetLibc)?.package
  ?? `underleaf-${nodeOs}-${targetCpu}${nodeOs === "linux" && targetLibc === "musl" ? "-musl" : ""}`
const version = values.version ?? manifest.version
await rm(work, { recursive: true, force: true })
await mkdir(work, { recursive: true })
const specifierFor = file => {
  const relative = path.relative(work, file).split(path.sep).join("/")
  return relative.startsWith("../") ? relative : `./${relative}`
}

// Bun embeds files uncompressed, so text, WASM, fonts and shared libraries are
// stored gzip-compressed (`name.gz`) when that saves at least a tenth. The
// runtime inflates them on extraction (fonts, native files, Paged.js) and the
// local editor sends them with `Content-Encoding: gzip`.
let embeddedRaw = 0
let embeddedStored = 0
async function compressed(source, destination, { copyRaw = false } = {}) {
  const bytes = await readFile(source)
  embeddedRaw += bytes.length
  const packed = bytes.length >= 1024 ? gzipSync(bytes, { level: 9, params: { [zlib.Z_PARAM_MEM_LEVEL]: 9 } }) : undefined
  if (packed && packed.length <= bytes.length * 0.9 && path.basename(source) !== "index.html") {
    await mkdir(path.dirname(destination), { recursive: true })
    await writeFile(`${destination}.gz`, packed)
    embeddedStored += packed.length
    return `${destination}.gz`
  }
  embeddedStored += bytes.length
  if (!copyRaw) return source
  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, bytes)
  return destination
}

async function listFiles(directory, prefix = "") {
  const found = []
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...await listFiles(path.join(directory, entry.name), relative))
    else if (entry.isFile()) found.push(relative)
  }
  return found
}

// Generate an entry that embeds every font file; Bun has no directory embeds.
const fonts = await listFiles(fontsRoot)
const hash = createHash("sha256").update(version)
const imports = []
const entries = []
for (const [index, relative] of fonts.entries()) {
  const bytes = await readFile(path.join(fontsRoot, relative))
  hash.update(relative).update("\0").update(bytes)
  const specifier = specifierFor(await compressed(path.join(fontsRoot, relative), path.join(work, "fonts", ...relative.split("/"))))
  imports.push(`import font${index} from ${JSON.stringify(specifier)} with { type: "file" }`)
  entries.push(`  ${JSON.stringify(relative)}: font${index},`)
}

// Files read at runtime by path. Embedded paths keep their directory (see
// `naming` below), so the OCR language directory stays a directory.
const playwrightCore = path.dirname(Bun.resolveSync("playwright-core/package.json", path.dirname(Bun.resolveSync("playwright/package.json", root))))
const files = {
  pagedBundle: specifierFor(await compressed(path.join(path.dirname(Bun.resolveSync("pagedjs", root)), "..", "dist", "paged.min.js"), path.join(work, "pagedjs", "paged.min.js"))),
  playwrightBrowsers: path.relative(work, path.join(playwrightCore, "browsers.json")).split(path.sep).join("/"),
  ocrLanguage: path.relative(work, path.join(path.dirname(Bun.resolveSync("@tesseract.js-data/eng", root)), "4.0.0", "eng.traineddata.gz")).split(path.sep).join("/"),
}
// sharp's addon links libvips through a relative rpath, so both packages are
// embedded with their layout and extracted together before sharp loads.
const sharpPlatform = nodeOs === "linux" && targetLibc === "musl" ? `linuxmusl-${targetCpu}` : `${nodeOs}-${targetCpu}`
const sharpDirectory = path.dirname(Bun.resolveSync("sharp/package.json", root))
const sharpNativePackage = `@img/sharp-${sharpPlatform}`
const sharpNativeDirectory = path.dirname(Bun.resolveSync(`${sharpNativePackage}/package.json`, sharpDirectory))
const nativePackages = [[sharpNativePackage, sharpNativeDirectory]]
try {
  const libvips = `@img/sharp-libvips-${sharpPlatform}`
  nativePackages.push([libvips, path.dirname(Bun.resolveSync(`${libvips}/package.json`, sharpNativeDirectory))])
} catch { /* Windows builds carry libvips inside the addon package. */ }
const nativeEntries = []
for (const [name, directory] of nativePackages) {
  for (const relative of await listFiles(directory)) {
    if (!/\.(node|so(\.\d+)*|dylib|dll)$/.test(relative)) continue
    hash.update(`${name}/${relative}`).update("\0").update(await readFile(path.join(directory, relative)))
    const index = imports.length
    const stored = await compressed(path.join(directory, relative), path.join(work, "native", ...name.split("/"), ...relative.split("/")))
    imports.push(`import native${index} from ${JSON.stringify(specifierFor(stored))} with { type: "file" }`)
    nativeEntries.push(`    ${JSON.stringify(`${name}/${relative}`)}: native${index},`)
  }
}
const sharpAddons = (await listFiles(sharpNativeDirectory)).filter(relative => relative.endsWith(".node"))
if (sharpAddons.length !== 1) throw new Error(`Expected one sharp addon in ${sharpNativeDirectory}, found ${sharpAddons.length}.`)
const sharpNative = `${sharpNativePackage}/${sharpAddons[0]}`
const assetVersion = `${version}+${hash.digest("hex").slice(0, 16)}`

// The local editor (`underleaf open`): the Vite build, read and served
// straight from the executable, so it is not extracted.
const editorBindings = []
// Each served directory is staged whole under .cli-binary/, so its files keep
// their layout whether or not they were compressed.
const embedFile = async (file, staged) => {
  const stored = await compressed(file, staged, { copyRaw: true })
  const index = imports.length
  imports.push(`import editor${index} from ${JSON.stringify(specifierFor(stored))} with { type: "file" }`)
  editorBindings.push(`editor${index}`)
  return `editor${index}`
}
const editorBuild = path.join(root, "dist")
const editorFiles = await listFiles(editorBuild).catch(() => [])
const editorEntries = []
if (editorFiles.includes("index.html")) {
  const skipped = relative => ["fonts", "bundle-stats.json"].includes(relative.split("/")[0]) || relative.endsWith(".map")
  let indexBinding
  for (const relative of editorFiles.filter(relative => !skipped(relative))) {
    const binding = await embedFile(path.join(editorBuild, relative), path.join(work, "editor", ...relative.split("/")))
    if (relative === "index.html") indexBinding = binding
  }
  editorEntries.push(`  editorDirectory: path.dirname(${indexBinding}),`)
} else if (process.env.UNDERLEAF_REQUIRE_EDITOR === "1") {
  throw new Error("The web editor build is missing. Run `bun run build` before building the CLI binary.")
} else {
  process.stderr.write("Warning: no web editor build in dist/; `underleaf open` will be unavailable. Run `bun run build` first.\n")
}
// Referenced so the bundler embeds every file, not only the ones named above.
editorEntries.push(`  editorFiles: [${editorBindings.join(", ")}],`)

const entry = [
  "// Generated by scripts/build-cli-binary.mjs. Do not edit.",
  'import path from "node:path"',
  'import { fileURLToPath } from "node:url"',
  'import { runStandalone } from "../packages/cli/src/standalone"',
  ...Object.entries(files).map(([name, specifier]) => `import ${name} from ${JSON.stringify(specifier)} with { type: "file" }`),
  ...imports,
  "",
  "await runStandalone({",
  `  version: ${JSON.stringify(assetVersion)},`,
  "  pagedBundle,",
  "  playwrightBrowsers,",
  "  ocrLanguageDirectory: path.dirname(ocrLanguage),",
  '  ocrWorker: fileURLToPath(new URL("./ocr-worker.js", import.meta.url)),',
  ...editorEntries,
  `  sharpNative: ${JSON.stringify(sharpNative)},`,
  "  nativeFiles: {",
  ...nativeEntries,
  "  },",
  "  fonts: {",
  ...entries.map(line => `  ${line}`),
  "  },",
  "})",
  "",
].join("\n")
// Tesseract starts its own worker thread from a script path; embed it as a
// second entry point so it exists inside the executable.
const ocrWorker = '// Generated by scripts/build-cli-binary.mjs. Do not edit.\nimport "tesseract.js/src/worker-script/node/index.js"\n'

const entryFile = path.join(work, "entry.ts")
await writeFile(entryFile, entry)
await writeFile(path.join(work, "ocr-worker.ts"), ocrWorker)
await mkdir(path.dirname(outfile), { recursive: true })

// napi-rs and sharp loaders try every platform package in turn; keep only the
// ones that match the target so the other libc's copies are not embedded.
const platformPackages = {
  name: "target-platform-packages",
  setup(build) {
    build.onResolve({ filter: /^(@[^/]+\/)?[^/]*(linux|darwin|win32|freebsd|android|wasm32)[^/]*(\/.*)?$/ }, async args => {
      const name = args.path.split("/").slice(0, args.path.startsWith("@") ? 2 : 1).join("/")
      let packageJson
      try {
        const resolved = Bun.resolveSync(`${name}/package.json`, args.resolveDir)
        packageJson = JSON.parse(await readFile(resolved, "utf8"))
      } catch {
        return undefined
      }
      const allows = (list, value) => !Array.isArray(list) || list.includes(value)
      const matches = allows(packageJson.os, nodeOs) && allows(packageJson.cpu, targetCpu) && (nodeOs !== "linux" || allows(packageJson.libc, targetLibc))
      return matches ? undefined : { path: args.path, external: true }
    })
  },
}

// PDF.js loads its canvas peer and its fake worker through runtime-computed
// `require`/`import()` calls the bundler cannot follow. Make both static and
// expose the canvas peer, so pdfjs-canvas.ts shares the exact build PDF.js uses.
const PDFJS_REQUIRE = 'process.getBuiltinModule("module").createRequire(import.meta.url)'
const pdfjsStatic = {
  name: "pdfjs-static-peers",
  setup(build) {
    build.onLoad({ filter: /[\\/]pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.mjs$/ }, async args => {
      const source = await readFile(args.path, "utf8")
      const uses = source.split(PDFJS_REQUIRE).length - 1
      if (uses !== 2) throw new Error(`pdfjs-dist changed: expected 2 runtime require calls in ${args.path}, found ${uses}.`)
      const prelude = [
        'import * as __underleafPdfjsCanvasModule from "@napi-rs/canvas";',
        'import * as __underleafPdfjsWorker from "./pdf.worker.mjs";',
        "const __underleafPdfjsCanvas = __underleafPdfjsCanvasModule.default ?? __underleafPdfjsCanvasModule;",
        'globalThis[Symbol.for("underleaf.pdfjs-canvas")] = __underleafPdfjsCanvas;',
        "globalThis.pdfjsWorker ??= __underleafPdfjsWorker;",
        "",
      ].join("\n")
      const patched = source.replaceAll(PDFJS_REQUIRE, `((id) => id === "@napi-rs/canvas" ? __underleafPdfjsCanvas : ${PDFJS_REQUIRE}(id))`)
      return { contents: prelude + patched, loader: "js" }
    })
  },
}

// tesseract.js-core's Emscripten loaders read their .wasm beside the script;
// use the variants with the WASM inlined, and only the LSTM ones.
const tesseractCore = {
  name: "tesseract-inline-wasm",
  setup(build) {
    build.onLoad({ filter: /[\\/]tesseract\.js[\\/]src[\\/]worker-script[\\/]node[\\/]getCore\.js$/ }, async args => {
      const source = await readFile(args.path, "utf8")
      let count = 0
      const contents = source.replace(/require\('tesseract\.js-core\/(tesseract-core[a-z-]*)'\)/g, (_, name) => {
        count += 1
        // tesseract.js passes a boolean where getCore expects an OEM, so it
        // picks the full cores; the LSTM cores run Underleaf's LSTM_ONLY OCR.
        return `require('tesseract.js-core/${name.endsWith("-lstm") ? name : `${name}-lstm`}.wasm.js')`
      })
      if (count !== 6) throw new Error(`tesseract.js changed: expected 6 core variants in ${args.path}, found ${count}.`)
      return { contents, loader: "js" }
    })
  },
}

// Load sharp's addon from the extracted copy (see prepareStandaloneSharp).
const SHARP_LOCAL = "require(`../src/build/Release/sharp-${runtimePlatform}-${version}.node`)"
const sharpLoader = {
  name: "sharp-extracted-addon",
  setup(build) {
    build.onLoad({ filter: /[\\/]sharp[\\/]dist[\\/]sharp\.[cm]js$/ }, async args => {
      const source = await readFile(args.path, "utf8")
      if (!source.includes(SHARP_LOCAL)) throw new Error(`sharp changed: its local addon require is missing in ${args.path}.`)
      const extracted = 'globalThis[Symbol.for("underleaf.sharp-native")]'
      return { contents: source.replace(SHARP_LOCAL, `(${extracted} ? require(${extracted}) : ${SHARP_LOCAL})`), loader: "js" }
    })
  },
}

// Playwright forks a download script from its package directory; re-enter the
// executable in the download role instead. It also reads its package.json and
// browsers.json from `__dirname` as it loads, and Bun freezes `__dirname` to the
// build machine's path: inline both, or Playwright fails to load on every other
// computer (and every PDF fails with it).
const playwrightDownload = {
  name: "playwright-download-role",
  setup(build) {
    build.onLoad({ filter: /[\\/]playwright-core[\\/]lib[\\/]coreBundle\.js$/ }, async args => {
      const source = await readFile(args.path, "utf8")
      const packageRoot = path.dirname(path.dirname(args.path))
      const replaceOnce = (text, pattern, replacement, what) => {
        const uses = text.match(pattern)?.length ?? 0
        if (uses !== 1) throw new Error(`playwright-core changed: expected 1 ${what} in ${args.path}, found ${uses}.`)
        return text.replace(pattern, replacement)
      }
      const inline = async (file) => JSON.stringify(JSON.parse(await readFile(path.join(packageRoot, file), "utf8")))
      let contents = replaceOnce(source, /(\w+)\.fork\(libPath\("entry", "oopBrowserDownload\.js"\)\)/g,
        (_, childProcess) => `${childProcess}.spawn(process.execPath, [], { stdio: ["inherit", "inherit", "inherit", "ipc"], env: { ...process.env, UNDERLEAF_STANDALONE_ROLE: "playwright-download" } })`,
        "download fork")
      const packageJson = await inline("package.json")
      contents = replaceOnce(contents, /require\(\w+\.default\.join\(packageRoot, "package\.json"\)\)/g, () => packageJson, "package.json read")
      const browsersJson = await inline("browsers.json")
      contents = replaceOnce(contents, /require\(\w+\.default\.join\(packageRoot, "browsers\.json"\)\)/g, () => browsersJson, "browsers.json read")
      return { contents, loader: "js" }
    })
  },
}

const result = await Bun.build({
  plugins: [platformPackages, pdfjsStatic, tesseractCore, sharpLoader, playwrightDownload],
  entrypoints: [entryFile, path.join(work, "ocr-worker.ts")],
  root,
  naming: { entry: "[name].[ext]", asset: "[dir]/[name].[ext]" },
  compile: { target, outfile },
  minify: true,
  sourcemap: values.sourcemap ? "linked" : "none",
  tsconfig: path.join(root, "tsconfig.json"),
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __UNDERLEAF_BUILD__: JSON.stringify({ version, npmPackage }),
  },
  // Optional Playwright integrations that Underleaf never loads.
  external: ["chromium-bidi", "chromium-bidi/*", "electron"],
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
await rm(work, { recursive: true, force: true })
// With --sourcemap the executable embeds its sourcemaps; the copies beside it are not needed.
for (const output of result.outputs) if (output.path.endsWith(".map")) await rm(output.path, { force: true })
const size = (await stat(outfile)).size
const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`
process.stdout.write(`${outfile} (${megabytes(size)}, ${target}, ${npmPackage}@${version}, assets ${assetVersion}; compressed embeds ${megabytes(embeddedRaw)} -> ${megabytes(embeddedStored)})\n`)
