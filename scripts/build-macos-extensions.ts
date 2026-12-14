/**
 * Builds the macOS app's system extensions into `Underleaf.app` (called by scripts/build-desktop-app.ts):
 *
 * - `Contents/PlugIns/UnderleafPreview.appex`: Quick Look preview (Space in Finder), HTML made by
 *   apps/desktop/native/macos/UnderleafDocument.swift.
 * - `Contents/PlugIns/UnderleafThumbnail.appex`: Quick Look thumbnail (Finder icons and gallery).
 * - `Contents/Library/Spotlight/UnderleafSpotlight.mdimporter`: Spotlight importer (title, authors, text).
 *
 * Compiled with the Xcode command line tools (swiftc, clang); no Xcode project. The extensions must be
 * sandboxed to load: `signMacApp` signs them with their entitlements after the app is signed.
 */
import { execFile } from "node:child_process"
import { mkdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)
const root = path.resolve(import.meta.dir, "..")
const sources = path.join(root, "apps/desktop/native/macos")
export const DOCUMENT_UTI = "xyz.underleaf.document"
const MINIMUM = "12.0"

type Plist = string | number | boolean | Plist[] | { [key: string]: Plist }

function plistValue(value: Plist, indent: string): string {
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  if (typeof value === "string") return `${indent}<string>${escape(value)}</string>`
  if (typeof value === "boolean") return `${indent}<${value}/>`
  if (typeof value === "number") return `${indent}<integer>${value}</integer>`
  if (Array.isArray(value)) return `${indent}<array>\n${value.map((v) => plistValue(v, `${indent}  `)).join("\n")}\n${indent}</array>`
  const entries = Object.entries(value).map(([key, v]) => `${indent}  <key>${escape(key)}</key>\n${plistValue(v, `${indent}  `)}`)
  return `${indent}<dict>\n${entries.join("\n")}\n${indent}</dict>`
}

export function plist(value: Plist): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${plistValue(value, "")}\n</plist>\n`
}

const SANDBOX = plist({ "com.apple.security.app-sandbox": true, "com.apple.security.files.user-selected.read-only": true })

async function sdk(): Promise<string> {
  return (await run("xcrun", ["--sdk", "macosx", "--show-sdk-path"])).stdout.trim()
}

interface Extension {
  name: string
  id: string
  point: string
  principal: string
  sources: string[]
  attributes: Record<string, Plist>
}

const EXTENSIONS: Extension[] = [
  {
    name: "UnderleafPreview",
    id: "xyz.underleaf.app.preview",
    point: "com.apple.quicklook.preview",
    principal: "PreviewProvider",
    sources: ["UnderleafDocument.swift", "PreviewProvider.swift"],
    attributes: { QLIsDataBasedPreview: true, QLSupportedContentTypes: [DOCUMENT_UTI], QLSupportsSearchableItems: false },
  },
  {
    name: "UnderleafThumbnail",
    id: "xyz.underleaf.app.thumbnail",
    point: "com.apple.quicklook.thumbnail",
    principal: "ThumbnailProvider",
    sources: ["UnderleafDocument.swift", "ThumbnailProvider.swift"],
    attributes: { QLSupportedContentTypes: [DOCUMENT_UTI], QLThumbnailMinimumDimension: 16 },
  },
]

/** Builds the extensions into `bundle` (Underleaf.app) for `arch` ("arm64" or "x64"). */
export async function buildMacExtensions(bundle: string, version: string, arch: string): Promise<string[]> {
  const target = `${arch === "x64" ? "x86_64" : "arm64"}-apple-macos${MINIMUM}`
  const sdkPath = await sdk()
  const built: string[] = []
  for (const ext of EXTENSIONS) {
    const appex = path.join(bundle, "Contents", "PlugIns", `${ext.name}.appex`)
    await rm(appex, { recursive: true, force: true })
    await mkdir(path.join(appex, "Contents", "MacOS"), { recursive: true })
    await run("xcrun", [
      "swiftc", "-O", "-target", target, "-sdk", sdkPath,
      "-application-extension", "-parse-as-library", "-module-name", ext.name,
      ...ext.sources.map((file) => path.join(sources, file)),
      // An extension has no main: Foundation's extension entry point runs it.
      "-Xlinker", "-e", "-Xlinker", "_NSExtensionMain",
      "-o", path.join(appex, "Contents", "MacOS", ext.name),
    ], { maxBuffer: 10_000_000 })
    await writeFile(path.join(appex, "Contents", "Info.plist"), plist({
      CFBundleDevelopmentRegion: "en",
      CFBundleDisplayName: "Underleaf",
      CFBundleExecutable: ext.name,
      CFBundleIdentifier: ext.id,
      CFBundleInfoDictionaryVersion: "6.0",
      CFBundleName: ext.name,
      CFBundlePackageType: "XPC!",
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
      CFBundleSupportedPlatforms: ["MacOSX"],
      LSMinimumSystemVersion: MINIMUM,
      NSExtension: { NSExtensionAttributes: ext.attributes, NSExtensionPointIdentifier: ext.point, NSExtensionPrincipalClass: ext.principal },
    }))
    built.push(appex)
  }

  const importer = path.join(bundle, "Contents", "Library", "Spotlight", "UnderleafSpotlight.mdimporter")
  await rm(importer, { recursive: true, force: true })
  await mkdir(path.join(importer, "Contents", "MacOS"), { recursive: true })
  const objects = path.join(root, "target", "macos-extensions", arch)
  await mkdir(objects, { recursive: true })
  const cc = ["clang", "-O2", "-target", target, "-isysroot", sdkPath]
  await run("xcrun", [...cc, "-c", path.join(sources, "spotlight", "main.c"), "-o", path.join(objects, "main.o")])
  await run("xcrun", [...cc, "-fobjc-arc", "-c", path.join(sources, "spotlight", "GetMetadataForFile.m"), "-o", path.join(objects, "metadata.o")])
  await run("xcrun", [...cc, "-bundle", path.join(objects, "main.o"), path.join(objects, "metadata.o"),
    "-framework", "CoreFoundation", "-framework", "CoreServices", "-framework", "Foundation",
    "-o", path.join(importer, "Contents", "MacOS", "UnderleafSpotlight")])
  await writeFile(path.join(importer, "Contents", "Info.plist"), plist({
    CFBundleDevelopmentRegion: "en",
    CFBundleExecutable: "UnderleafSpotlight",
    CFBundleIdentifier: "xyz.underleaf.app.spotlight",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "UnderleafSpotlight",
    CFBundlePackageType: "BNDL",
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    CFBundleDocumentTypes: [{ CFBundleTypeRole: "MDImporter", LSItemContentTypes: [DOCUMENT_UTI] }],
    CFPlugInDynamicRegisterFunction: "",
    CFPlugInDynamicRegistration: "NO",
    CFPlugInFactories: { "0E4C3C55-7C1B-4F7A-9B0D-2C6A1E8F5D31": "UnderleafImporterFactory" },
    CFPlugInTypes: { "8B08C4BF-415B-11D8-B3F9-0003936726FC": ["0E4C3C55-7C1B-4F7A-9B0D-2C6A1E8F5D31"] },
    CFPlugInUnloadFunction: "",
    LSMinimumSystemVersion: MINIMUM,
  }))
  return built
}

/**
 * Ad-hoc signs the app: everything inside first, then each extension again with the sandbox it needs
 * to load, then the app itself so its seal covers the re-signed extensions.
 */
export async function signMacApp(bundle: string, extensions: string[]): Promise<void> {
  const options = { maxBuffer: 10_000_000 }
  await run("codesign", ["--force", "--deep", "--sign", "-", bundle], options)
  const entitlements = path.join(root, "target", "macos-extensions", "extension.entitlements")
  await mkdir(path.dirname(entitlements), { recursive: true })
  await writeFile(entitlements, SANDBOX)
  for (const appex of extensions) await run("codesign", ["--force", "--sign", "-", "--entitlements", entitlements, appex], options)
  await run("codesign", ["--force", "--sign", "-", bundle], options)
  await run("codesign", ["--verify", "--deep", "--strict", bundle], options)
}
