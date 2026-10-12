import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { createRequire } from "node:module"
import { mkdir, rm, cp, writeFile, readFile, chmod } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { digestFile, releaseFiles } from "./release-files.mjs"
import { collectReleaseLicenses } from "./release-licenses.mjs"
import { copyNodeDistribution, NODE_VERSION } from "./node-distribution.mjs"
import { readInstalledPackageManifest } from "./package-manifest.mjs"

const run = promisify(execFile)
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const require = createRequire(import.meta.url)
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
const target = `${process.platform}-${process.arch}`
if (!["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"].includes(target)) throw new Error(`Unsupported distribution target: ${target}`)
const name = `underleaf-${manifest.version}-${target}`
const directory = path.join(root, "release-cli", name)
await run(process.execPath, [path.join(root, "scripts/build-cli.mjs")], { cwd: root, maxBuffer: 10_000_000 })
await rm(directory, { recursive: true, force: true })
await mkdir(path.join(directory, "bin"), { recursive: true })
await cp(path.join(root, "dist-cli"), path.join(directory, "lib"), { recursive: true, verbatimSymlinks: true })
await mkdir(path.join(directory, "runtime"))
const nodeName = process.platform === "win32" ? "node.exe" : "node"
const nodeDistribution = await copyNodeDistribution(path.join(directory, "runtime"), path.join(root, ".cli-runtime-cache"), target)

// Resolve exactly the installed versions, including host-native optional packages.
const names = ["@myriaddreamin/typst-ts-node-compiler", "@napi-rs/canvas", "@napi-rs/keyring", "pdfjs-dist", "playwright", "mermaid", "tesseract.js", "@tesseract.js-data/eng", "sharp", "heic-decode", "libheif-js", "ws"]
const dependencies = {}
for (const dependency of names) {
  const installed = await readInstalledPackageManifest(dependency)
  dependencies[dependency] = installed.version
}
await writeFile(path.join(directory, "lib/package.json"), JSON.stringify({ name: "underleaf-runtime", version: manifest.version, private: true, type: "module", dependencies }, null, 2))
await run("bun", ["install", "--production", "--ignore-scripts"], { cwd: path.join(directory, "lib"), maxBuffer: 10_000_000 })

// Mermaid has no dependency on a user's browser; ship its private Chromium helper.
const { chromium } = require("playwright")
const executable = chromium.executablePath()
// Retain the complete app bundle on macOS and the complete browser directory elsewhere.
let browserDirectory = path.dirname(executable)
while (!/^chromium-\d+$/.test(path.basename(browserDirectory))) {
  if (browserDirectory === path.dirname(browserDirectory)) throw new Error("Cannot locate the installed private Chromium distribution.")
  browserDirectory = path.dirname(browserDirectory)
}
await cp(browserDirectory, path.join(directory, "lib/assets/chromium"), { recursive: true, verbatimSymlinks: true })
const relativeChromium = path.relative(browserDirectory, executable).split(path.sep).join("/")
await writeFile(path.join(directory, "lib/installation.json"), JSON.stringify({ version: 1, target, nodeVersion: `v${NODE_VERSION}`, chromium: `assets/chromium/${relativeChromium}` }, null, 2))

if (process.platform === "win32") {
  await writeFile(path.join(directory, "bin/underleaf.cmd"), '@echo off\r\n"%~dp0..\\runtime\\node.exe" "%~dp0..\\lib\\main.js" %*\r\n')
} else {
  await writeFile(path.join(directory, "bin/underleaf"), '#!/bin/sh\nUNDERLEAF_INSTALL_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 1\nexec "$UNDERLEAF_INSTALL_DIR/runtime/node" "$UNDERLEAF_INSTALL_DIR/lib/main.js" "$@"\n')
  await chmod(path.join(directory, "bin/underleaf"), 0o755)
  await chmod(path.join(directory, "runtime/node"), 0o755)
}

const bundle = JSON.parse(await readFile(path.join(directory, "lib/bundle-manifest.json"), "utf8"))
await collectReleaseLicenses({ root, directory, inputs: Object.keys(bundle.inputs), nodeLicense: nodeDistribution.license })
await cp(path.join(root, "scripts/cli-installation.mjs"), path.join(directory, "install.mjs"))
await cp(path.join(root, "scripts/release-files.mjs"), path.join(directory, "release-files.mjs"))
if (process.platform === "win32") await writeFile(path.join(directory, "install.cmd"), '@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0install.mjs" %*\r\n')
else {
  await writeFile(path.join(directory, "install.sh"), '#!/bin/sh\nUNDERLEAF_RELEASE_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1\nexec "$UNDERLEAF_RELEASE_DIR/runtime/node" "$UNDERLEAF_RELEASE_DIR/install.mjs" "$@"\n', { mode: 0o755 })
}
await cp(path.join(root, "docs/underleaf-cli.md"), path.join(directory, "README.md"))
await writeFile(path.join(directory, "release-manifest.json"), JSON.stringify({ version: 1, release: name, target, files: await releaseFiles(directory) }, null, 2))
const archive = `${directory}.tar.gz`
await run("tar", ["-czf", archive, "-C", path.dirname(directory), name], { maxBuffer: 10_000_000 })
const hash = await digestFile(archive)
await writeFile(`${archive}.sha256`, `${hash}  ${path.basename(archive)}\n`)
process.stdout.write(`${archive}\nSHA-256: ${hash}\n`)
