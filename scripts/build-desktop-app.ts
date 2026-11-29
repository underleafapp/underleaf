#!/usr/bin/env bun
// Builds the Underleaf desktop app (apps/desktop, Electron) for this computer's
// platform: Underleaf.app on macOS, an Underleaf folder on Windows and Linux,
// plus the archive the release ships and the app updates itself from
// (underleaf-desktop-<os>-<cpu>.tar.gz, .zip on Windows). The app runs the
// installed `underleaf` CLI as its engine (apps/desktop/src/engine.ts); pass
// --engine to bundle an executable inside it instead (a development build).
//
// macOS builds are ad-hoc signed, never notarized: install them with --install,
// the install script or the app's own updater, never as a browser download
// (see CLAUDE.md, CLI distribution).
//
//   bun scripts/build-desktop-app.ts [--version 1.2.3] [--out dist-desktop] [--engine <underleaf executable>] [--install]
import { execFile } from "node:child_process"
import { chmod, copyFile, cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs, promisify } from "node:util"
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses"
import { packager } from "@electron/packager"
import { createCanvas, loadImage } from "@napi-rs/canvas"

const run = promisify(execFile)
const root = path.resolve(import.meta.dir, "..")
const { values } = parseArgs({ options: { version: { type: "string" }, out: { type: "string" }, engine: { type: "string" }, install: { type: "boolean" } } })

const platform = process.platform as "darwin" | "linux" | "win32"
const arch = process.arch
if (!["darwin", "linux", "win32"].includes(platform)) throw new Error(`No desktop app for ${platform}.`)
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")) as { version: string }
const version = values.version ?? manifest.version
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a semver version: ${version}`)
const electronVersion = (JSON.parse(await readFile(path.join(root, "node_modules/electron/package.json"), "utf8")) as { version: string }).version

const out = path.resolve(values.out ?? path.join(root, "dist-desktop"))
const work = path.join(out, ".build")
const appDir = path.join(work, "app")
const resources = path.join(work, "resources")
await rm(work, { recursive: true, force: true })
await mkdir(appDir, { recursive: true })
await mkdir(resources, { recursive: true })

// 1. The main process and the preload, bundled by Bun (Electron's main process itself runs on Node).
for (const [entry, file] of [["main.ts", "main.cjs"], ["preload.ts", "preload.cjs"]]) {
  const result = await Bun.build({ entrypoints: [path.join(root, "apps/desktop/src", entry)], target: "node", format: "cjs", external: ["electron", "original-fs"], minify: true })
  if (!result.success) throw new AggregateError(result.logs, `Could not bundle ${entry}`)
  await Bun.write(path.join(appDir, file), result.outputs[0]!)
}
await writeFile(path.join(appDir, "package.json"), JSON.stringify({ name: "underleaf-desktop", productName: "Underleaf", version, main: "main.cjs" }, null, 2))

// 2. Icons: the leaf over two sheets at large sizes, the plain leaf below 128px.
const largeIcon = path.join(root, "apps/desktop/icons/AppIcon.png")
const smallIcon = path.join(root, "apps/desktop/icons/AppIconSmall.png")
async function png(size: number): Promise<Buffer> {
  const image = await loadImage(await readFile(size < 128 ? smallIcon : largeIcon))
  const canvas = createCanvas(size, size)
  canvas.getContext("2d").drawImage(image, 0, 0, size, size)
  return canvas.encode("png")
}
let icon: string | undefined
if (platform === "darwin") {
  const iconset = path.join(work, "AppIcon.iconset")
  await mkdir(iconset)
  for (const size of [16, 32, 128, 256, 512]) {
    await writeFile(path.join(iconset, `icon_${size}x${size}.png`), await png(size))
    await writeFile(path.join(iconset, `icon_${size}x${size}@2x.png`), await png(size * 2))
  }
  icon = path.join(work, "AppIcon.icns")
  await run("iconutil", ["-c", "icns", iconset, "-o", icon])
} else if (platform === "win32") {
  // An .ico of PNG images (Windows Vista and later read these).
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const images = await Promise.all(sizes.map(png))
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((size, index) => {
    const entry = 6 + 16 * index
    header.writeUInt8(size >= 256 ? 0 : size, entry); header.writeUInt8(size >= 256 ? 0 : size, entry + 1)
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(images[index]!.length, entry + 8); header.writeUInt32LE(offset, entry + 12)
    offset += images[index]!.length
  })
  icon = path.join(work, "AppIcon.ico")
  await writeFile(icon, Buffer.concat([header, ...images]))
}
// Linux windows and launchers read a PNG.
await writeFile(path.join(resources, "icon.png"), await png(512))

// 3. A bundled engine, for development builds only.
const extraResource = [path.join(resources, "icon.png")]
if (values.engine) {
  const engineDir = path.join(resources, "engine")
  await mkdir(engineDir)
  const bundled = path.join(engineDir, platform === "win32" ? "underleaf.exe" : "underleaf")
  await copyFile(path.resolve(values.engine), bundled)
  await chmod(bundled, 0o755)
  extraResource.push(engineDir)
}

// 4. Package with Electron.
const documentType = {
  CFBundleDocumentTypes: [{ CFBundleTypeName: "Underleaf Document", CFBundleTypeRole: "Editor", LSHandlerRank: "Owner", LSItemContentTypes: ["xyz.underleaf.uleaf"] }],
  UTExportedTypeDeclarations: [{
    UTTypeIdentifier: "xyz.underleaf.uleaf",
    UTTypeDescription: "Underleaf Document",
    UTTypeConformsTo: ["public.zip-archive", "public.data", "public.content"],
    UTTypeTagSpecification: { "public.filename-extension": ["uleaf"], "public.mime-type": ["application/vnd.underleaf+zip"] },
  }],
  LSMinimumSystemVersion: "12.0",
  NSHumanReadableCopyright: "Underleaf",
}
const [packaged] = await packager({
  dir: appDir,
  out: work,
  platform,
  arch,
  electronVersion,
  name: "Underleaf",
  executableName: platform === "linux" ? "underleaf-desktop" : "Underleaf",
  appVersion: version,
  buildVersion: version,
  appBundleId: "xyz.underleaf.app",
  appCategoryType: "public.app-category.productivity",
  appCopyright: "Underleaf",
  darwinDarkModeSupport: true,
  extendInfo: documentType,
  icon,
  extraResource,
  asar: true,
  prune: false,
  overwrite: true,
  quiet: true,
  win32metadata: { CompanyName: "Underleaf", ProductName: "Underleaf", FileDescription: "Underleaf", InternalName: "Underleaf" },
})
if (!packaged) throw new Error("Electron Packager made nothing.")

// 5. One predictable name per platform: Underleaf.app, or an Underleaf folder.
const bundleName = platform === "darwin" ? "Underleaf.app" : "Underleaf"
const bundle = path.join(out, bundleName)
await rm(bundle, { recursive: true, force: true })
await rename(platform === "darwin" ? path.join(packaged, "Underleaf.app") : packaged, bundle)

// Fuses switch off what the shipped app never uses, so nothing can turn the
// executable into a plain Node runtime or load code from outside app.asar.
await flipFuses(platform === "darwin" ? bundle : path.join(bundle, platform === "win32" ? "Underleaf.exe" : "underleaf-desktop"), {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
})

// Ad-hoc signature: required to run on Apple silicon; no Apple account involved.
if (platform === "darwin") {
  await run("codesign", ["--force", "--deep", "--sign", "-", bundle], { maxBuffer: 10_000_000 })
  await run("codesign", ["--verify", "--deep", "--strict", bundle], { maxBuffer: 10_000_000 })
}

// 6. The release archive (also what the updater downloads).
const archive = path.join(out, `underleaf-desktop-${platform}-${arch}.${platform === "win32" ? "zip" : "tar.gz"}`)
await rm(archive, { force: true })
// Windows: the system's bsdtar writes .zip (a GNU tar from Git can come first on PATH).
const tar = platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
await run(tar, platform === "win32" ? ["-a", "-cf", archive, "-C", out, bundleName] : ["-czf", archive, "-C", out, bundleName], { maxBuffer: 10_000_000 })
await rm(work, { recursive: true, force: true })
process.stdout.write(`Built ${bundle}\nArchived ${archive}\n`)

// 7. Install on this computer, the way the install scripts do.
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
