#!/usr/bin/env bun
/**
 * Builds the desktop app for this computer: the pages (`vite build`), the engine and command line
 * (`cargo build -p underleaf-mcp --bin underleaf-mcp`), the app's main process (apps/desktop), then packs them with
 * Electron into `Underleaf.app` (macOS, ad-hoc signed) or an `Underleaf` folder, and archives it
 * as the release asset `underleaf-desktop-<os>-<cpu>.tar.gz` (`.zip` on Windows).
 *
 *   bun scripts/build-desktop-app.ts [--version 1.2.3] [--out dist-desktop] [--arch x64] [--skip-pages] [--skip-engine]
 *
 * `--arch x64` on an Apple silicon Mac cross-builds the Intel app.
 */
import { execFile } from "node:child_process"
import { chmod, copyFile, cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { parseArgs, promisify } from "node:util"
import { packager } from "@electron/packager"
import { buildMacExtensions, DOCUMENT_UTI, signMacApp } from "./build-macos-extensions"
import { buildWindowsThumbnails } from "./build-windows-thumbnails"

const run = promisify(execFile)
const root = path.resolve(import.meta.dir, "..")
const { values } = parseArgs({ options: { version: { type: "string" }, out: { type: "string" }, "skip-pages": { type: "boolean" }, "skip-engine": { type: "boolean" }, arch: { type: "string" } } })

const platform = process.platform as "darwin" | "linux" | "win32"
const arch = (values.arch ?? process.arch) as "x64" | "arm64"
if (!["darwin", "linux", "win32"].includes(platform)) throw new Error(`No desktop app for ${platform}.`)
if (arch !== process.arch && !(platform === "darwin" && arch === "x64")) throw new Error(`Cannot build ${platform}-${arch} on ${platform}-${process.arch}.`)
// Cargo's own folder for this computer, or one per target when cross-building.
const rustTarget = arch === process.arch ? undefined : "x86_64-apple-darwin"
const release = path.join(root, "target", rustTarget ?? "", "release")
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")) as { version: string }
const version = values.version ?? manifest.version
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a semver version: ${version}`)
const electronVersion = (JSON.parse(await readFile(path.join(root, "node_modules/electron/package.json"), "utf8")) as { version: string }).version

async function step(command: string[], env: Record<string, string> = {}): Promise<void> {
  const child = Bun.spawn(command, { cwd: root, env: { ...process.env, ...env }, stdout: "inherit", stderr: "inherit" })
  if ((await child.exited) !== 0) throw new Error(`${command.join(" ")} failed`)
}

if (!values["skip-pages"]) await step([process.execPath, "run", "build"])
const mcpName = platform === "win32" ? "underleaf-mcp.exe" : "underleaf-mcp"
if (!values["skip-engine"]) await step([process.env.CARGO ?? "cargo", "build", "--release", "-p", "underleaf-mcp", "--bin", "underleaf-mcp", ...(rustTarget ? ["--target", rustTarget] : [])], { UNDERLEAF_VERSION: version })
await step([process.execPath, "apps/desktop/build.ts"])

// What goes inside the app: the main process, the preload and the pages.
const stage = path.join(root, "target", "desktop-stage")
await rm(stage, { recursive: true, force: true })
await mkdir(stage, { recursive: true })
await cp(path.join(root, "apps/desktop/build"), path.join(stage, "build"), { recursive: true })
await cp(path.join(root, "dist"), path.join(stage, "dist"), { recursive: true })
// Not for the app: the build's size report, and KaTeX's .ttf and .woff fonts, which its stylesheet
// lists after the .woff2 that Chromium always takes.
await rm(path.join(stage, "dist", "bundle-stats.json"), { force: true })
for (const file of await readdir(path.join(stage, "dist", "assets"))) {
  if (/^KaTeX_.*\.(ttf|woff)$/.test(file)) await rm(path.join(stage, "dist", "assets", file))
}
await writeFile(
  path.join(stage, "package.json"),
  // desktopName: the Linux desktop file the app's windows and launcher badge belong to (file-types.ts writes it).
  JSON.stringify({ name: "underleaf-desktop", productName: "Underleaf", version, license: "GPL-3.0-or-later", main: "build/main.cjs", desktopName: "underleaf.desktop" }, null, 2),
)

const out = path.resolve(values.out ?? path.join(root, "dist-desktop"))
await mkdir(out, { recursive: true })
const icons = path.join(root, "apps/desktop/icons")
const [packed] = await packager({
  dir: stage,
  out: path.join(out, ".packager"),
  name: "Underleaf",
  executableName: platform === "linux" ? "underleaf-desktop-bin" : "Underleaf",
  platform,
  arch,
  electronVersion,
  appVersion: version,
  buildVersion: version,
  appBundleId: "xyz.underleaf.app",
  appCategoryType: "public.app-category.productivity",
  appCopyright: "Underleaf",
  icon: path.join(icons, platform === "darwin" ? "icon.icns" : platform === "win32" ? "icon.ico" : "icon.png"),
  asar: true,
  prune: false,
  overwrite: true,
  darwinDarkModeSupport: true,
  win32metadata: { CompanyName: "Underleaf", ProductName: "Underleaf", FileDescription: "Underleaf" },
  extendInfo: {
    LSMinimumSystemVersion: "12.0",
    CFBundleDocumentTypes: [
      { CFBundleTypeName: "Underleaf Document", CFBundleTypeRole: "Editor", LSHandlerRank: "Owner", LSItemContentTypes: [DOCUMENT_UTI] },
      { CFBundleTypeName: "Underleaf Document Package", CFBundleTypeRole: "Editor", LSHandlerRank: "Owner", LSItemContentTypes: ["xyz.underleaf.uleaf"] },
    ],
    // The document files: `.underleaf` (what the editor writes) and `.uleaf` (a document packed with its files).
    // Quick Look and Spotlight find their extensions by the first one.
    UTExportedTypeDeclarations: [
      {
        UTTypeIdentifier: DOCUMENT_UTI,
        UTTypeDescription: "Underleaf Document",
        UTTypeConformsTo: ["public.data", "public.content"],
        UTTypeTagSpecification: { "public.filename-extension": ["underleaf"], "public.mime-type": ["application/vnd.underleaf+json"] },
      },
      {
        UTTypeIdentifier: "xyz.underleaf.uleaf",
        UTTypeDescription: "Underleaf Document Package",
        UTTypeConformsTo: ["public.zip-archive", "public.data", "public.content"],
        UTTypeTagSpecification: { "public.filename-extension": ["uleaf"], "public.mime-type": ["application/vnd.underleaf+zip"] },
      },
    ],
    // Handoff: the document in front, offered to the person's other Macs (main.ts).
    NSUserActivityTypes: ["xyz.underleaf.app.editing"],
  },
})
if (!packed) throw new Error("Electron packager made nothing.")

const bundleName = platform === "darwin" ? "Underleaf.app" : "Underleaf"
const bundle = path.join(out, bundleName)
await rm(bundle, { recursive: true, force: true })
await rename(path.join(packed, platform === "darwin" ? "Underleaf.app" : ""), bundle)
await rm(path.join(out, ".packager"), { recursive: true, force: true })

// The engine, which is also the MCP server the agents are given, sits beside the app's executable.
const beside = platform === "darwin" ? path.join(bundle, "Contents", "MacOS") : bundle
await copyFile(path.join(release, mcpName), path.join(beside, mcpName))
await chmod(path.join(beside, mcpName), 0o755)
if (platform === "linux") {
  await copyFile(path.join(icons, "icon.png"), path.join(bundle, "resources", "icon.png"))
  // Chromium's sandbox needs unprivileged user namespaces or a setuid helper, which many distributions
  // (Ubuntu 24.04 and later) and root don't allow, and it must be turned off before any app code runs.
  // `underleaf-desktop`, the name installs and the updater start, is a script that starts the app without it.
  const script = path.join(bundle, "underleaf-desktop")
  await writeFile(script, '#!/bin/sh\nhere="$(dirname "$(readlink -f "$0")")"\nexec "$here/underleaf-desktop-bin" --no-sandbox "$@"\n')
  await chmod(script, 0o755)
  await rm(path.join(bundle, "chrome-sandbox"), { force: true })
}
if (platform === "win32") {
  // Explorer's thumbnails for Underleaf documents, registered by the app at start (apps/desktop/src/file-types.ts).
  await buildWindowsThumbnails(path.join(bundle, "UnderleafThumbnails.dll"))
}
if (platform === "darwin") {
  // Quick Look (preview and thumbnail) and Spotlight, inside the app.
  const extensions = await buildMacExtensions(bundle, version, arch)
  await signMacApp(bundle, extensions)
}

const archive = path.join(out, `underleaf-desktop-${platform}-${arch}.${platform === "win32" ? "zip" : "tar.gz"}`)
await rm(archive, { force: true })
const tar = platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
await run(tar, platform === "win32" ? ["-a", "-cf", archive, "-C", out, bundleName] : ["-czf", archive, "-C", out, bundleName], { maxBuffer: 10_000_000 })
process.stdout.write(`Built ${bundle}\nArchived ${archive}\n`)
