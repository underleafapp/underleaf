import path from "node:path"
import { randomUUID } from "node:crypto"
import { mkdir, readFile, readdir, stat } from "node:fs/promises"
import JSZip from "jszip"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { RuntimeError } from "../errors"
import { writeAtomicFile } from "../files/io"

/**
 * `.uleaf` is the file people share, import and export: one zip holding
 * `uleaf.json` (format marker), `document.json` (the V2 document) and
 * `assets/` (its images). Inside a library a document is a `.underleaf` file
 * with its images in `<name>.assets/` beside it; packing and unpacking
 * rewrite the image paths between the two layouts.
 */
export const ULEAF_EXTENSION = ".uleaf"
const MARKER = { format: "uleaf", version: 1 } as const
const PACKAGE_ASSETS = "assets"
export const MAX_ULEAF_BYTES = 200 * 1024 * 1024
const MAX_UNPACKED_BYTES = 500 * 1024 * 1024
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

const assetDirectory = (file: string) => `${path.basename(file).replace(/\.underleaf$/i, "")}.assets`

/** Every string in the document that starts with `from/` now starts with `to/`. */
function rewriteAssetPaths<T>(value: T, from: string, to: string): T {
  if (typeof value === "string") return (value.startsWith(`${from}/`) ? `${to}/${value.slice(from.length + 1)}` : value) as T
  if (Array.isArray(value)) return value.map((entry) => rewriteAssetPaths(entry, from, to)) as T
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rewriteAssetPaths(entry, from, to)])) as T
  return value
}

/** A file name for the document's title, as the export's suggested name. */
export function uleafFileName(title: string): string {
  const stem = title.normalize("NFC").replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, "").replace(/\s+/g, " ").trim().slice(0, 120)
  return `${stem || "Untitled"}${ULEAF_EXTENSION}`
}

/** Pack a library document and its images into `.uleaf` bytes. */
export async function packUleaf(file: string): Promise<{ bytes: Uint8Array; fileName: string; document: UnderleafDocument }> {
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse(JSON.parse(await readFile(file, "utf8")))
  const zip = new JSZip()
  zip.file("uleaf.json", JSON.stringify(MARKER))
  zip.file("document.json", JSON.stringify(rewriteAssetPaths(document, assetDirectory(file), PACKAGE_ASSETS), null, 2))
  const assets = path.join(path.dirname(file), assetDirectory(file))
  let entries: string[] = []
  try { entries = await readdir(assets) } catch { /* no images */ }
  for (const name of entries) {
    if (!ASSET_NAME.test(name)) continue
    const full = path.join(assets, name)
    if ((await stat(full)).isFile()) zip.file(`${PACKAGE_ASSETS}/${name}`, await readFile(full))
  }
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 }, mimeType: "application/vnd.underleaf+zip" })
  return { bytes, fileName: uleafFileName(document.title), document }
}

/**
 * Read `.uleaf` bytes (or a plain `.underleaf` JSON document) into a new
 * document: the parsed document, with a fresh id, and its images. Nothing is
 * written; see {@link writeImportedDocument}.
 */
export async function unpackUleaf(bytes: Uint8Array): Promise<{ document: UnderleafDocument; assets: Map<string, Uint8Array> }> {
  if (bytes.byteLength > MAX_ULEAF_BYTES) throw new RuntimeError("INVALID_INPUT", "This file is larger than 200 MB.")
  const assets = new Map<string, Uint8Array>()
  const notUnderleaf = () => new RuntimeError("INVALID_INPUT", "This is not an Underleaf document.")
  let raw: unknown
  if (bytes[0] === 0x7b /* { */) {
    try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) } catch { throw notUnderleaf() }
  } else {
    let zip: JSZip
    try { zip = await JSZip.loadAsync(bytes) } catch { throw notUnderleaf() }
    const marker = zip.file("uleaf.json"), body = zip.file("document.json")
    if (!marker || !body) throw notUnderleaf()
    let parsedMarker: { format?: unknown; version?: unknown }
    try { parsedMarker = JSON.parse(await marker.async("string")) as typeof parsedMarker } catch { throw notUnderleaf() }
    if (parsedMarker?.format !== "uleaf") throw notUnderleaf()
    if (typeof parsedMarker.version === "number" && parsedMarker.version > MARKER.version) throw new RuntimeError("INVALID_INPUT", "This document was made by a newer Underleaf. Update Underleaf to open it.")
    try { raw = JSON.parse(await body.async("string")) } catch { throw new RuntimeError("DOCUMENT_INVALID", "This Underleaf document is damaged.") }
    let total = 0
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || !entry.name.startsWith(`${PACKAGE_ASSETS}/`)) continue
      const name = entry.name.slice(PACKAGE_ASSETS.length + 1)
      // Only flat, plain names: nothing can be written outside the document's image folder.
      if (!ASSET_NAME.test(name)) continue
      const data = await entry.async("uint8array")
      total += data.byteLength
      if (total > MAX_UNPACKED_BYTES) throw new RuntimeError("INVALID_INPUT", "This document's images are too large.")
      assets.set(name, data)
    }
  }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(raw)
  if (!parsed.success) throw new RuntimeError("DOCUMENT_INVALID", "This Underleaf document is damaged or from an unsupported version.")
  // An imported document is a copy: it gets its own id so it never collides with the original.
  return { document: { ...parsed.data, id: randomUUID() }, assets }
}

/** Write an unpacked document as `file` with its images beside it, pointing its image paths there. */
export async function writeImportedDocument(file: string, imported: { document: UnderleafDocument; assets: Map<string, Uint8Array> }): Promise<void> {
  const directory = assetDirectory(file)
  const document = rewriteAssetPaths(imported.document, PACKAGE_ASSETS, directory)
  if (imported.assets.size > 0) {
    const assets = path.join(path.dirname(file), directory)
    await mkdir(assets, { recursive: true })
    for (const [name, data] of imported.assets) await writeAtomicFile(path.join(assets, name), data, { overwrite: true })
  }
  await writeAtomicFile(file, new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`), { overwrite: false })
}
