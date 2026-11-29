#!/usr/bin/env node
// Builds Underleaf.app: the native window (apps/macos/Underleaf) around the
// editor. The app runs the installed `underleaf` executable as its engine
// (~/.underleaf/bin/underleaf, see findEngine in main.swift), so the app and
// the CLI are always one version. Pass --engine to bundle an executable
// inside the app instead (a development build). The release workflow ships the
// app in the macOS npm packages and the install script copies it into
// ~/Applications, where Launchpad and Spotlight find it.
//
// Ad-hoc signed, never notarized: install it with this script (--install) or
// the install script, never as a browser download (see CLAUDE.md, CLI distribution).
//
//   node scripts/build-mac-app.mjs [--version 1.2.3] [--out dist-mac] [--engine <underleaf executable>] [--install]
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const run = promisify(execFile)
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const { values } = parseArgs({ options: { version: { type: "string" }, out: { type: "string" }, engine: { type: "string" }, install: { type: "boolean" } } })
if (process.platform !== "darwin") throw new Error("Underleaf.app builds on macOS only.")

const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
const version = values.version ?? manifest.version
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a semver version: ${version}`)

const out = path.resolve(values.out ?? path.join(root, "dist-mac"))
const app = path.join(out, "Underleaf.app")
const contents = path.join(app, "Contents")
await rm(app, { recursive: true, force: true })
await mkdir(path.join(contents, "MacOS"), { recursive: true })
await mkdir(path.join(contents, "Resources"), { recursive: true })

// The window.
const swiftTarget = process.arch === "arm64" ? "arm64-apple-macos12.0" : "x86_64-apple-macos12.0"
await run("swiftc", ["-swift-version", "5", "-O", "-target", swiftTarget, "-framework", "AppKit", "-framework", "WebKit", path.join(root, "apps/macos/Underleaf/main.swift"), "-o", path.join(contents, "MacOS", "Underleaf")], { maxBuffer: 10_000_000 })

// A bundled engine, for development builds only.
if (values.engine) {
  const bundled = path.join(contents, "Resources", "underleaf", "bin", "underleaf")
  await mkdir(path.dirname(bundled), { recursive: true })
  await copyFile(path.resolve(values.engine), bundled)
  await chmod(bundled, 0o755)
}

// The icon: the leaf over two sheets (public/underleaf-app-icon.svg) at Finder and
// Dock sizes, and the plain leaf below 128px, where the sheets turn to mush.
const iconset = path.join(os.tmpdir(), `underleaf-${process.pid}.iconset`)
await mkdir(iconset, { recursive: true })
const largeIcon = path.join(root, "apps/macos/Underleaf/AppIcon.png")
const smallIcon = path.join(root, "apps/macos/Underleaf/AppIconSmall.png")
for (const size of [16, 32, 128, 256, 512]) {
  for (const [scale, suffix] of [[1, ""], [2, "@2x"]]) {
    const pixels = size * scale
    const source = pixels < 128 ? smallIcon : largeIcon
    await run("sips", ["-z", String(pixels), String(pixels), source, "--out", path.join(iconset, `icon_${size}x${size}${suffix}.png`)])
  }
}
await run("iconutil", ["-c", "icns", iconset, "-o", path.join(contents, "Resources", "AppIcon.icns")])
await rm(iconset, { recursive: true, force: true })

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Underleaf</string>
  <key>CFBundleDisplayName</key><string>Underleaf</string>
  <key>CFBundleIdentifier</key><string>xyz.underleaf.app</string>
  <key>CFBundleExecutable</key><string>Underleaf</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Underleaf</string>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>Underleaf Document</string>
      <key>CFBundleTypeRole</key><string>Editor</string>
      <key>LSHandlerRank</key><string>Owner</string>
      <key>LSItemContentTypes</key><array><string>xyz.underleaf.uleaf</string></array>
    </dict>
  </array>
  <key>UTExportedTypeDeclarations</key>
  <array>
    <dict>
      <key>UTTypeIdentifier</key><string>xyz.underleaf.uleaf</string>
      <key>UTTypeDescription</key><string>Underleaf Document</string>
      <key>UTTypeConformsTo</key><array><string>public.zip-archive</string><string>public.data</string><string>public.content</string></array>
      <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>uleaf</string></array><key>public.mime-type</key><array><string>application/vnd.underleaf+zip</string></array></dict>
    </dict>
  </array>
</dict>
</plist>
`
await writeFile(path.join(contents, "Info.plist"), plist)

// Ad-hoc signature: required to run on Apple silicon; no Apple account involved.
await run("codesign", ["--force", "--deep", "--sign", "-", app], { maxBuffer: 10_000_000 })
await run("codesign", ["--verify", "--deep", "--strict", app], { maxBuffer: 10_000_000 })
process.stdout.write(`Built ${app}\n`)

if (values.install) {
  const applications = path.join(os.homedir(), "Applications")
  await mkdir(applications, { recursive: true })
  const installed = path.join(applications, "Underleaf.app")
  await rm(installed, { recursive: true, force: true })
  // ditto keeps the signature and adds no quarantine flag.
  await run("ditto", [app, installed])
  await run("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", installed]).catch(() => undefined)
  process.stdout.write(`Installed ${installed}\n`)
}
