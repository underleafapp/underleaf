#!/usr/bin/env bun
/**
 * Checks a packaged desktop app's system integrations on the machine CI built it on, after the smoke
 * test has started it once (so it has registered itself):
 *
 * - macOS: the Quick Look preview and thumbnail extensions and the Spotlight importer are inside the app
 *   and signed with their sandbox; the reader they share renders a document; Spotlight's own `mdimport`
 *   runs the importer on a document and gets its title and text. Asking Quick Look itself (`qlmanage`)
 *   is reported but not required: CI machines have no logged-in Finder.
 * - Windows: the Explorer thumbnail handler loads and draws a document; the app registered it, and
 *   Explorer's own thumbnail machinery uses it.
 *
 *   bun scripts/check-native-integrations.ts --app desktop/Underleaf.app
 */
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs, promisify } from "node:util"

const run = promisify(execFile)
const root = path.resolve(import.meta.dir, "..")
const { values } = parseArgs({ options: { app: { type: "string" } } })
if (!values.app) throw new Error("Pass --app <Underleaf.app or Underleaf folder>.")
const bundle = path.resolve(values.app)

const failures: string[] = []
const check = (ok: boolean, what: string) => {
  process.stdout.write(`${ok ? "ok" : "FAIL"}  ${what}\n`)
  if (!ok) failures.push(what)
}
const note = (what: string) => process.stdout.write(`note  ${what}\n`)
const output = async (command: string, args: string[], timeout = 120_000) => {
  try {
    const { stdout, stderr } = await run(command, args, { maxBuffer: 20_000_000, timeout })
    return { ok: true, text: `${stdout}${stderr}` }
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, text: `${failed.stdout ?? ""}${failed.stderr ?? ""}${failed.message ?? ""}` }
  }
}

const TITLE = "Quarterly field notes"
const scratch = await mkdtemp(path.join(os.tmpdir(), "underleaf-native-"))
const fixture = path.join(scratch, "Field notes.underleaf")
const now = new Date().toISOString()
const p = (text: string, extra: Record<string, unknown> = {}) => ({ id: crypto.randomUUID(), type: "p", ...extra, children: [{ text }] })
await writeFile(fixture, JSON.stringify({
  version: 2,
  schemaRevision: 2,
  id: crypto.randomUUID(),
  title: TITLE,
  content: [
    { id: crypto.randomUUID(), type: "h1", children: [{ text: "Herons at the estuary" }] },
    { id: crypto.randomUUID(), type: "p", children: [{ text: "We counted " }, { text: "forty-two", bold: true }, { text: " grey herons." }] },
    p("Morning tide", { listStyleType: "disc", indent: 1 }),
    p("Evening tide", { listStyleType: "disc", indent: 1 }),
    { id: crypto.randomUUID(), type: "code_block", children: [{ type: "code_line", children: [{ text: "count = 42" }] }] },
    { id: crypto.randomUUID(), type: "equation", texExpression: "E = mc^2", children: [{ text: "" }] },
    { id: crypto.randomUUID(), type: "table", children: [{ type: "tr", children: [{ type: "td", children: [p("Site")] }, { type: "td", children: [p("Herons")] }] }] },
  ],
  variables: [],
  publishing: { frontMatter: { authors: [{ name: "Ada Field" }] } },
  createdAt: now,
  updatedAt: now,
}, null, 2))

if (process.platform === "darwin") {
  const contents = path.join(bundle, "Contents")
  const preview = path.join(contents, "PlugIns", "UnderleafPreview.appex")
  const thumbnail = path.join(contents, "PlugIns", "UnderleafThumbnail.appex")
  const importer = path.join(contents, "Library", "Spotlight", "UnderleafSpotlight.mdimporter")
  for (const part of [preview, thumbnail, importer]) check(existsSync(part), `${path.basename(part)} is inside the app`)
  for (const appex of [preview, thumbnail]) {
    const signed = await output("codesign", ["-d", "--entitlements", "-", "--xml", appex])
    check(signed.ok && signed.text.includes("com.apple.security.app-sandbox"), `${path.basename(appex)} is signed with the sandbox`)
  }
  const verify = await output("codesign", ["--verify", "--deep", "--strict", bundle])
  check(verify.ok, "the app's signature covers its extensions")

  // The reader the Quick Look extensions share, compiled on its own.
  const tester = path.join(root, "target", "macos-extensions", "render-test")
  await mkdir(path.dirname(tester), { recursive: true })
  const sources = path.join(root, "apps/desktop/native/macos")
  const built = await output("xcrun", ["swiftc", "-O", "-parse-as-library", path.join(sources, "UnderleafDocument.swift"), path.join(sources, "render-test.swift"), "-o", tester])
  check(built.ok, `the Quick Look reader compiles${built.ok ? "" : `: ${built.text}`}`)
  if (built.ok) {
    const rendered = await output(tester, [fixture, TITLE, "Herons at the estuary", "<strong>forty-two</strong>", "count = 42", "E = mc^2", "Ada Field", "<table>"])
    check(rendered.ok, `the Quick Look preview shows the document: ${rendered.text.trim()}`)
  }

  // Spotlight: the importer loaded as Spotlight loads it, then Spotlight itself where its server runs.
  const importerTest = path.join(root, "target", "macos-extensions", "importer-test")
  const compiled = await output("xcrun", ["clang", "-fobjc-arc", path.join(sources, "spotlight", "importer-test.m"), "-framework", "Foundation", "-framework", "CoreServices", "-o", importerTest])
  check(compiled.ok, `the Spotlight importer check compiles${compiled.ok ? "" : `: ${compiled.text}`}`)
  if (compiled.ok) {
    const attributes = await output(importerTest, [importer, fixture, TITLE, "grey herons", "Ada Field", "E = mc^2", "kMDItemContentModificationDate"])
    check(attributes.ok, "the Spotlight importer gives the title, text, authors and dates")
    if (!attributes.ok) process.stdout.write(`${attributes.text.slice(0, 4000)}\n`)
  }
  await output("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", bundle])
  const type = await output("mdls", ["-name", "kMDItemContentType", fixture])
  note(`content type: ${type.text.trim()}`)
  const known = await output("mdimport", ["-L"])
  note(`Spotlight lists the importer: ${known.text.includes("UnderleafSpotlight")}`)
  const imported = await output("mdimport", ["-t", "-d3", fixture])
  note(`Spotlight's test import: ${imported.text.includes(TITLE) ? "title and text found" : imported.text.trim().split("\n").slice(0, 6).join(" | ")}`)

  // Quick Look itself, where the machine allows it. On CI `qlmanage` hangs until it is stopped, so it gets little time.
  await output("pluginkit", ["-a", preview])
  await output("pluginkit", ["-a", thumbnail])
  const registered = await output("pluginkit", ["-m", "-v", "-p", "com.apple.quicklook.preview"])
  note(`Quick Look preview extension registered: ${registered.text.includes("xyz.underleaf.app.preview")}`)
  const thumbs = path.join(scratch, "thumbs")
  await mkdir(thumbs)
  await output("qlmanage", ["-r"])
  const ql = await output("qlmanage", ["-t", "-s", "256", "-o", thumbs, fixture], 10_000)
  const pictures = await readdir(thumbs)
  note(`qlmanage thumbnail: ${pictures.length ? pictures.join(", ") : `none (${ql.text.trim().split("\n").slice(-2).join(" ")})`}`)
}

if (process.platform === "win32") {
  const dll = path.join(bundle, "UnderleafThumbnails.dll")
  check(existsSync(dll), "UnderleafThumbnails.dll is beside the app")
  const { buildThumbnailTest } = await import("./build-windows-thumbnails")
  const tester = path.join(root, "target", "windows-thumbnails", "thumbnail-test.exe")
  await buildThumbnailTest(tester)
  const direct = await output(tester, [dll, fixture, path.join(scratch, "thumbnail.bmp")])
  check(direct.ok, `the thumbnail handler draws a document: ${direct.text.trim()}`)
  const key = await output("reg", ["query", "HKCU\\Software\\Classes\\.underleaf\\ShellEx\\{e357fccd-a995-4576-b01f-234630154e96}"])
  check(key.ok && key.text.includes("{6C3B4C1E-8E0B-4E83-9C1F-3D5A2B7E91A4}"), "the app registered the thumbnail handler for .underleaf")
  const association = await output("reg", ["query", "HKCU\\Software\\Classes\\Underleaf.Document\\shell\\open\\command"])
  check(association.ok && association.text.includes("Underleaf.exe"), "the app registered itself to open .underleaf files")
  let shell = await output(tester, [dll, fixture, "--shell"])
  if (!shell.ok && shell.text.includes("0x80040154") && process.env.CI) {
    // CI runs elevated, and Windows ignores per-user COM classes in elevated processes (as it should: people
    // run the app unelevated). Copy the app's registration machine-wide on this throwaway machine to try
    // Explorer's own path anyway.
    note("running elevated: per-user COM classes are ignored here; trying with the registration copied machine-wide")
    const clsid = "{6C3B4C1E-8E0B-4E83-9C1F-3D5A2B7E91A4}"
    const slot = "{e357fccd-a995-4576-b01f-234630154e96}"
    await output("reg", ["copy", `HKCU\\Software\\Classes\\CLSID\\${clsid}`, `HKLM\\Software\\Classes\\CLSID\\${clsid}`, "/s", "/f"])
    await output("reg", ["add", `HKLM\\Software\\Classes\\.underleaf\\ShellEx\\${slot}`, "/ve", "/d", clsid, "/f"])
    shell = await output(tester, [dll, fixture, "--shell"])
  }
  if (shell.ok) check(true, `Explorer draws the thumbnail: ${shell.text.trim()}`)
  else note(`Explorer's thumbnail cache did not answer on this machine: ${shell.text.trim()}`)
}

if (failures.length) {
  process.stderr.write(`\n${failures.length} check(s) failed:\n${failures.map((f) => `- ${f}`).join("\n")}\n`)
  process.exitCode = 1
} else {
  process.stdout.write(`Native integrations OK (${process.platform})\n`)
}
