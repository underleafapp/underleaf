#!/usr/bin/env bun
// Builds the Underleaf desktop app (apps/tauri, Tauri) for this computer's
// platform: Underleaf.app on macOS, an Underleaf folder on Windows and Linux,
// plus the archive the release ships and the app updates itself from
// (underleaf-desktop-<os>-<cpu>.tar.gz, .zip on Windows). The app is one Rust
// program: the built editor pages are embedded in its executable and it holds the files,
// history, agents and Typst engine itself. Beside it ships `underleaf-mcp`, the headless
// MCP server Claude and Codex start (also the one the app gives its own agents), so
// they work with the app closed and always run the app's version.
//
// The layouts are what the install scripts and the updater expect:
//   macOS    Underleaf.app/Contents/MacOS/Underleaf, .../MacOS/underleaf-mcp
//   Linux    Underleaf/underleaf-desktop, Underleaf/underleaf-mcp, Underleaf/resources/icon.png
//   Windows  Underleaf/Underleaf.exe, Underleaf/underleaf-mcp.exe
//
// macOS builds are ad-hoc signed, never notarized: install them with --install,
// the install script or the app's own updater, never as a browser download
// (see CLAUDE.md, Distribution). Linux needs WebKitGTK to build and run
// (libwebkit2gtk-4.1-dev, as in .github/workflows/desktop.yml).
//
//   bun scripts/build-desktop-app.ts [--version 1.2.3] [--out dist-desktop] [--install]
import { execFile } from "node:child_process"
import { chmod, copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs, promisify } from "node:util"

const run = promisify(execFile)
const root = path.resolve(import.meta.dir, "..")
const { values } = parseArgs({ options: { version: { type: "string" }, out: { type: "string" }, install: { type: "boolean" } } })

const platform = process.platform as "darwin" | "linux" | "win32"
const arch = process.arch
if (!["darwin", "linux", "win32"].includes(platform)) throw new Error(`No desktop app for ${platform}.`)
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")) as { version: string }
const version = values.version ?? manifest.version
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a semver version: ${version}`)

// 0. The editor pages, embedded in the app.
const bun = process.execPath
{
  const child = Bun.spawn([bun, "run", "build"], { cwd: root, env: process.env, stdout: "inherit", stderr: "inherit" })
  if ((await child.exited) !== 0) throw new Error("bun run build failed")
}

// 1. The executables. TAURI_CONFIG sets the version the app reports and the pages it embeds.
// The pages folder is given relative to src-tauri/ (where tauri.conf.json lives): an absolute
// Windows path such as D:\a\x\dist reads as a URL with the scheme "d", and then nothing is embedded.
const tauriDir = path.join(root, "apps/tauri/src-tauri")
const frontendDist = path.relative(tauriDir, path.join(root, "dist")).split(path.sep).join("/")
const cargo = process.env.CARGO ?? "cargo"
const mcpName = process.platform === "win32" ? "underleaf-mcp.exe" : "underleaf-mcp"
await new Promise<void>((resolve, reject) => {
  const child = Bun.spawn([cargo, "build", "--release", "-p", "underleaf-app", "-p", "underleaf-mcp", "--features", "underleaf-app/custom-protocol"], {
    cwd: root,
    env: { ...process.env, UNDERLEAF_VERSION: version, TAURI_CONFIG: JSON.stringify({ version, build: { frontendDist } }) },
    stdout: "inherit",
    stderr: "inherit",
  })
  void child.exited.then((code) => (code === 0 ? resolve() : reject(new Error(`cargo build failed (${code})`))))
})
const mcpFile = path.join(root, "target/release", mcpName)
const built = path.join(root, "target/release", platform === "win32" ? "underleaf-app.exe" : "underleaf-app")

// The editor is embedded in the executable. A build that lost it (v0.4.7 on Windows) opens to a
// blank window, so fail here: every built page's name must be inside the binary.
{
  const binary = Buffer.from(await Bun.file(built).arrayBuffer())
  const bundled = (await readdir(path.join(root, "dist/assets"))).filter((name) => name.endsWith(".js")).slice(0, 5)
  const missing = ["index.html", ...bundled.map((name) => `assets/${name}`)].filter((name) => !binary.includes(Buffer.from(`/${name}`)))
  if (bundled.length === 0 || missing.length > 0) throw new Error(`The editor is not embedded in ${built} (missing ${missing.join(", ") || "dist/assets"}).`)
}
const icons = path.join(root, "apps/tauri/src-tauri/icons")

const out = path.resolve(values.out ?? path.join(root, "dist-desktop"))
const bundleName = platform === "darwin" ? "Underleaf.app" : "Underleaf"
const bundle = path.join(out, bundleName)
await rm(bundle, { recursive: true, force: true })
await mkdir(out, { recursive: true })

// 2. The bundle.
if (platform === "darwin") {
  const contents = path.join(bundle, "Contents")
  await mkdir(path.join(contents, "MacOS"), { recursive: true })
  await mkdir(path.join(contents, "Resources"), { recursive: true })
  await copyFile(built, path.join(contents, "MacOS", "Underleaf"))
  await chmod(path.join(contents, "MacOS", "Underleaf"), 0o755)
  await copyFile(mcpFile, path.join(contents, "MacOS", mcpName))
  await chmod(path.join(contents, "MacOS", mcpName), 0o755)
  await copyFile(path.join(icons, "icon.icns"), path.join(contents, "Resources", "AppIcon.icns"))
  await writeFile(path.join(contents, "Info.plist"), infoPlist(version))
  // Ad-hoc signature: required to run on Apple silicon; no Apple account involved.
  await run("codesign", ["--force", "--deep", "--sign", "-", bundle], { maxBuffer: 10_000_000 })
  await run("codesign", ["--verify", "--deep", "--strict", bundle], { maxBuffer: 10_000_000 })
} else {
  await mkdir(path.join(bundle, "resources"), { recursive: true })
  const executable = path.join(bundle, platform === "win32" ? "Underleaf.exe" : "underleaf-desktop")
  await copyFile(built, executable)
  await chmod(executable, 0o755)
  await copyFile(mcpFile, path.join(bundle, mcpName))
  await chmod(path.join(bundle, mcpName), 0o755)
  // Linux windows and launchers read a PNG (the Windows icon is compiled into the .exe).
  await copyFile(path.join(icons, "icon.png"), path.join(bundle, "resources", "icon.png"))
}

// 3. The release archive (also what the updater downloads).
const archive = path.join(out, `underleaf-desktop-${platform}-${arch}.${platform === "win32" ? "zip" : "tar.gz"}`)
await rm(archive, { force: true })
// Windows: the system's bsdtar writes .zip (a GNU tar from Git can come first on PATH).
const tar = platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
await run(tar, platform === "win32" ? ["-a", "-cf", archive, "-C", out, bundleName] : ["-czf", archive, "-C", out, bundleName], { maxBuffer: 10_000_000 })
process.stdout.write(`Built ${bundle}\nArchived ${archive}\n`)

// 4. Install on this computer, the way the install scripts do.
if (values.install) {
  if (platform === "darwin") {
    const applications = path.join(os.homedir(), "Applications")
    await mkdir(applications, { recursive: true })
    const installed = path.join(applications, "Underleaf.app")
    await rm(installed, { recursive: true, force: true })
    // ditto keeps the signature and adds no quarantine flag.
    await run("ditto", [bundle, installed])
    await run("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", installed]).catch(() => undefined)
    process.stdout.write(`Installed ${installed}\n`)
  } else if (platform === "linux") {
    const installed = path.join(os.homedir(), ".local/share/underleaf/Underleaf")
    await rm(installed, { recursive: true, force: true })
    await mkdir(path.dirname(installed), { recursive: true })
    await cp(bundle, installed, { recursive: true })
    process.stdout.write(`Installed ${installed} (run public/install.sh for the launcher entry)\n`)
  } else {
    process.stdout.write("On Windows, install with public/install.ps1 (it adds the Start menu entry).\n")
  }
}

function infoPlist(appVersion: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Underleaf</string>
  <key>CFBundleDisplayName</key><string>Underleaf</string>
  <key>CFBundleIdentifier</key><string>xyz.underleaf.app</string>
  <key>CFBundleExecutable</key><string>Underleaf</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${appVersion}</string>
  <key>CFBundleVersion</key><string>${appVersion}</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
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
      <key>UTTypeTagSpecification</key>
      <dict>
        <key>public.filename-extension</key><array><string>uleaf</string></array>
        <key>public.mime-type</key><array><string>application/vnd.underleaf+zip</string></array>
      </dict>
    </dict>
  </array>
</dict>
</plist>
`
}
