import path from "node:path"
import { randomUUID } from "node:crypto"
import { cp, open, readFile, readdir, rename, rm, stat } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { createBlankDocument } from "@underleaf/document-core/create"
import { LOCAL_TEMPLATES, documentFromTemplate, findLocalTemplate } from "./templates"
import { RuntimeError } from "../errors"
import { resolveProjectPath } from "../files/paths"
import { writeAtomicFile } from "../files/io"
import type { LocalFileRoom } from "./file-room"
import { MAX_ULEAF_BYTES, packUleaf, unpackUleaf, writeImportedDocument } from "../library/uleaf"

const MAX_REQUEST_BYTES = 16 * 1024
const MAX_FILES = 500
const MAX_DEPTH = 4
const TITLE_SCAN_BYTES = 16 * 1024
const MAX_PREVIEW_FILE_BYTES = 8 * 1024 * 1024
const MAX_PREVIEW_BLOCKS = 8
const MAX_PREVIEW_TEXT = 240

export type LocalPreviewKind = "heading" | "body" | "code" | "table" | "media" | "divider"
export interface LocalPreviewBlock { kind: LocalPreviewKind; text?: string }

const asRecord = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null

function plainText(value: unknown, separator = ""): string {
  const record = asRecord(value)
  if (!record) return ""
  if (typeof record.text === "string") return record.text
  if (!Array.isArray(record.children)) return ""
  return record.children.map((child) => plainText(child, separator)).filter(Boolean).join(separator)
}

function previewBlock(node: unknown): LocalPreviewBlock | null {
  const record = asRecord(node)
  if (!record) return null
  const type = typeof record.type === "string" ? record.type : "p"
  const clip = (text: string) => {
    const flat = text.replace(/[^\S\n]+/g, " ").replace(/\n\s*/g, "\n").trim()
    return flat.length > MAX_PREVIEW_TEXT ? `${flat.slice(0, MAX_PREVIEW_TEXT - 1)}…` : flat
  }
  if (type === "hr" || type === "pagebreak") return { kind: "divider" }
  if (type === "img" || type === "image" || type === "media_embed") return { kind: "media" }
  const kind: LocalPreviewKind = /^h[1-6]$/.test(type) ? "heading" : type === "code_block" ? "code" : type === "table" ? "table" : "body"
  const text = clip(plainText(record, kind === "code" ? "\n" : kind === "table" ? " · " : ""))
  return text ? { kind, text } : kind === "table" ? { kind } : null
}

/** The first blocks of a document, as plain text, for the home screen's cards. */
export async function readLocalPreview(file: string): Promise<LocalPreviewBlock[]> {
  try {
    if ((await stat(file)).size > MAX_PREVIEW_FILE_BYTES) return []
    const document = asRecord(JSON.parse(await readFile(file, "utf8")))
    if (!document || !Array.isArray(document.content)) return []
    const blocks: LocalPreviewBlock[] = []
    for (const node of document.content) {
      const block = previewBlock(node)
      if (block) blocks.push(block)
      if (blocks.length >= MAX_PREVIEW_BLOCKS) break
    }
    return blocks
  } catch { return [] }
}

export interface LocalFileSummary {
  /** Relative to the folder the editor was started in, with forward slashes. */
  path: string
  title: string
  modifiedAt: string
  size: number
  /** The document is open in an editor tab right now. */
  open: boolean
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
  response.end(JSON.stringify(value))
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength
    if (size > MAX_REQUEST_BYTES) return undefined
    chunks.push(chunk as Buffer)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  } catch { return undefined }
}

/**
 * Starred and trashed flags live beside each file, as `underleaf documents
 * trash|restore` writes them (see documents/local-lifecycle.ts).
 */
const flagsFile = (file: string) => path.join(path.dirname(file), `.${path.basename(file)}.state.json`)

async function readFlags(file: string): Promise<{ starred: boolean; trashed: boolean }> {
  try {
    const value: unknown = JSON.parse(await readFile(flagsFile(file), "utf8"))
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {}
    return { starred: record.starred === true, trashed: record.trashed === true }
  } catch { return { starred: false, trashed: false } }
}

/** The title near the top of a document file, without parsing the whole thing. */
async function readTitle(file: string): Promise<string | undefined> {
  const handle = await open(file, "r")
  try {
    const buffer = Buffer.alloc(TITLE_SCAN_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, TITLE_SCAN_BYTES, 0)
    const match = /"title"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(buffer.subarray(0, bytesRead).toString("utf8"))
    if (!match) return undefined
    const title: unknown = JSON.parse(match[1]!)
    return typeof title === "string" && title.trim() ? title.trim() : undefined
  } catch { return undefined }
  finally { await handle.close() }
}

/** Every `.underleaf` file under `root` (or only the trashed ones), newest first. Hidden folders and node_modules are skipped. */
export async function listLocalDocuments(root: string, openPaths: ReadonlySet<string>, options: { trashed?: boolean } = {}): Promise<{ files: LocalFileSummary[]; truncated: boolean }> {
  const found: string[] = []
  let truncated = false
  const walk = async (directory: string, depth: number) => {
    let entries
    try { entries = await readdir(directory, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (found.length >= MAX_FILES) { truncated = true; return }
      if (entry.name.startsWith(".")) continue
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && entry.name !== "node_modules") await walk(full, depth + 1)
      } else if (entry.isFile() && entry.name.endsWith(".underleaf")) {
        found.push(full)
      }
    }
  }
  await walk(root, 0)
  const files = (await Promise.all(found.map(async (file): Promise<LocalFileSummary | undefined> => {
    try {
      if ((await readFlags(file)).trashed !== (options.trashed === true)) return undefined
      const info = await stat(file)
      return {
        path: path.relative(root, file).split(path.sep).join("/"),
        title: await readTitle(file) ?? path.basename(file, ".underleaf"),
        modifiedAt: info.mtime.toISOString(),
        size: info.size,
        open: openPaths.has(file),
      }
    } catch { return undefined }
  }))).filter((entry): entry is LocalFileSummary => entry !== undefined)
  files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
  return { files, truncated }
}

/** A file name from a title: letters, digits, spaces and dashes, never empty. */
export function fileNameForTitle(title: string): string {
  const base = title.normalize("NFC").replace(/[^\p{L}\p{N} _-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80)
  return base || "Untitled"
}

/**
 * Write a new document named after `title` in `root`; never overwrites,
 * adds " 2", " 3", ... instead. `write` must fail when the file exists.
 */
async function writeUnique(root: string, title: string, write: (file: string) => Promise<void>): Promise<string> {
  const base = fileNameForTitle(title)
  for (let attempt = 1; attempt <= 100; attempt++) {
    const file = await resolveProjectPath(root, attempt === 1 ? `${base}.underleaf` : `${base} ${attempt}.underleaf`, true)
    if (await stat(file).then(() => true, () => false)) continue
    try {
      await write(file)
      return file
    } catch (error) {
      if (await stat(file).then(() => true, () => false)) continue
      throw error
    }
  }
  throw new RuntimeError("CONFLICT", "Pick another title: too many documents already use this one.")
}

/** Create a blank document in `root`. */
export async function createLocalDocument(root: string, title: string, templateId?: unknown): Promise<string> {
  const template = findLocalTemplate(templateId)
  if (templateId !== undefined && !template) throw new RuntimeError("INVALID_INPUT", "That template does not exist.")
  const document = template
    ? await documentFromTemplate(template, title)
    : createBlankDocument(title.trim() || "Untitled", { id: randomUUID(), createdAt: new Date().toISOString() })
  return writeUnique(root, title.trim() || document.title, (file) => writeAtomicFile(file, new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`), { overwrite: false }).then(() => undefined))
}

/** Import `.uleaf` (or `.underleaf`) bytes into `root` as a new document. */
export async function importLocalDocument(root: string, bytes: Uint8Array): Promise<string> {
  const imported = await unpackUleaf(bytes)
  return writeUnique(root, imported.document.title, (file) => writeImportedDocument(file, imported))
}

async function setTrashed(file: string, trashed: boolean): Promise<void> {
  const flags = await readFlags(file)
  await writeAtomicFile(flagsFile(file), new TextEncoder().encode(`${JSON.stringify({ ...flags, trashed }, null, 2)}\n`), { overwrite: true })
}

const exists = (file: string) => stat(file).then(() => true, () => false)

/** Another document in the same folder already called `title` (ignoring case), if any. */
async function titleTakenBy(file: string, title: string): Promise<string | undefined> {
  const directory = path.dirname(file)
  const wanted = title.trim().toLocaleLowerCase()
  let entries
  try { entries = await readdir(directory, { withFileTypes: true }) } catch { return undefined }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".underleaf") || entry.name.startsWith(".")) continue
    const other = path.join(directory, entry.name)
    if (other === file) continue
    const otherTitle = (await readTitle(other).catch(() => undefined)) ?? path.basename(other, ".underleaf")
    if (otherTitle.trim().toLocaleLowerCase() === wanted && !(await readFlags(other)).trashed) return other
  }
  return undefined
}

/** Move a document and what lives beside it (images, history, flags) to `target`. */
async function moveDocumentFiles(file: string, target: string): Promise<void> {
  const directory = path.dirname(file)
  const from = path.basename(file), to = path.basename(target)
  const companions: [string, string][] = [
    [file.replace(/\.underleaf$/i, ".assets"), target.replace(/\.underleaf$/i, ".assets")],
    [path.join(directory, `.${from}.history`), path.join(directory, `.${to}.history`)],
    [flagsFile(file), flagsFile(target)],
  ]
  await rename(file, target)
  for (const [source, destination] of companions) {
    if (await exists(source) && !(await exists(destination))) await rename(source, destination)
  }
}

/**
 * Give a document a new title. Two documents in one folder never share a
 * title. With `renameFile` (the document is not open in an editor, whose room
 * holds the path) the file and its companions take a name from the title
 * too, so the library and the folder agree; an open editor keeps its file and
 * picks the new title up from it. Returns the document's path afterwards.
 */
export async function renameLocalDocument(file: string, title: string, options: { renameFile?: boolean } = {}): Promise<string> {
  const document = asRecord(JSON.parse(await readFile(file, "utf8")))
  if (!document) throw new RuntimeError("INVALID_INPUT", "This file is not an Underleaf document.")
  const nextTitle = title.trim() || "Untitled"
  if (await titleTakenBy(file, nextTitle)) throw new RuntimeError("CONFLICT", `Another document is already called “${nextTitle}”.`)
  const next = { ...document, title: nextTitle, updatedAt: new Date().toISOString() }
  await writeAtomicFile(file, new TextEncoder().encode(`${JSON.stringify(next, null, 2)}\n`), { overwrite: true })
  if (!options.renameFile) return file
  const base = fileNameForTitle(nextTitle)
  if (path.basename(file, ".underleaf") === base) return file
  for (let attempt = 1; attempt <= 100; attempt++) {
    const target = path.join(path.dirname(file), attempt === 1 ? `${base}.underleaf` : `${base} ${attempt}.underleaf`)
    if (target === file) return file
    if (await exists(target)) continue
    await moveDocumentFiles(file, target)
    return target
  }
  return file
}

/** Copy a document (with its images) beside the original as "<title> copy". */
export async function duplicateLocalDocument(file: string): Promise<string> {
  const document = asRecord(JSON.parse(await readFile(file, "utf8")))
  if (!document) throw new RuntimeError("INVALID_INPUT", "This file is not an Underleaf document.")
  const title = `${typeof document.title === "string" && document.title.trim() ? document.title.trim() : path.basename(file, ".underleaf")} copy`
  const now = new Date().toISOString()
  const copy = { ...document, id: randomUUID(), title, createdAt: now, updatedAt: now }
  const created = await writeUnique(path.dirname(file), title, (target) => writeAtomicFile(target, new TextEncoder().encode(`${JSON.stringify(copy, null, 2)}\n`), { overwrite: false }).then(() => undefined))
  const assets = file.replace(/\.underleaf$/i, ".assets")
  if (await stat(assets).then((info) => info.isDirectory(), () => false)) await cp(assets, created.replace(/\.underleaf$/i, ".assets"), { recursive: true })
  return created
}

/** Delete a trashed document for good: the file, its images, its history and its flags. */
export async function deleteLocalDocument(file: string): Promise<void> {
  if (!(await readFlags(file)).trashed) throw new RuntimeError("CONFLICT", "Move the document to the trash before deleting it.")
  const directory = path.dirname(file), name = path.basename(file)
  await rm(file, { force: true })
  await rm(path.join(directory, `${name.replace(/\.underleaf$/i, "")}.assets`), { recursive: true, force: true })
  await rm(path.join(directory, `.${name}.history`), { recursive: true, force: true })
  await rm(flagsFile(file), { force: true })
}

/** Trash a document the way `underleaf documents trash` does; `underleaf documents restore` brings it back. */
export function trashLocalDocument(file: string): Promise<void> {
  return setTrashed(file, true)
}

/**
 * The home screen's API, for the library (or folder) the editor serves:
 * - `GET /api/local/files[?trashed=1]` lists documents (or the trash);
 * - `POST /api/local/files` creates one (`{ title }`) and opens it;
 * - `POST /api/local/rename` (`{ path, title }`) and `/duplicate` (`{ path }`);
 * - `POST /api/local/open|trash|restore|delete` (`{ path }`) opens, trashes,
 *   restores or deletes a trashed one for good;
 * - `POST /api/local/import` (body: `.uleaf` bytes) adds a copy and opens it;
 * - `GET /api/local/preview?path=…` returns the first blocks as plain text;
 * - `GET /api/local/export?path=…` (or `?session=…`) downloads a `.uleaf`.
 * Returns false for paths it doesn't own.
 */
export async function handleLocalFiles(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: {
    root: string
    sameOrigin: boolean
    rooms: Iterable<LocalFileRoom>
    openFile: (file: string) => Promise<{ sessionId: string }>
    closeFile: (file: string) => Promise<void>
  },
): Promise<boolean> {
  const route = /^\/api\/local\/(files|open|trash|restore|delete|import|export|preview|rename|duplicate|templates)$/.exec(url.pathname)?.[1]
  if (!route) return false
  const method = request.method ?? "GET"
  const root = await resolveProjectPath(context.root, ".")
  const rooms = [...context.rooms]
  const openPaths = new Set(rooms.map((room) => room.path))
  const relative = (file: string) => path.relative(root, file).split(path.sep).join("/")
  try {
    if (route === "files" && method === "GET") {
      json(response, 200, { folder: path.basename(root), ...await listLocalDocuments(root, openPaths, { trashed: url.searchParams.get("trashed") === "1" }) })
      return true
    }
    if (route === "templates") {
      const { underleafMarkdown } = await import("@underleaf/document-export/headless-underleaf-markdown")
      json(response, 200, {
        templates: LOCAL_TEMPLATES.map((template) => {
          const parsed = underleafMarkdown.parse(template.markdown)
          const front = parsed.frontMatter?.title ? [{ kind: "heading" as const, text: parsed.frontMatter.title }] : []
          const blocks = [...front, ...(Array.isArray(parsed.content) ? parsed.content : []).map(previewBlock).filter((block): block is LocalPreviewBlock => block !== null)].slice(0, MAX_PREVIEW_BLOCKS)
          return { id: template.id, name: template.name, description: template.description, blocks }
        }),
      })
      return true
    }
    if (route === "preview") {
      const requested = url.searchParams.get("path")
      if (!requested?.endsWith(".underleaf")) { json(response, 400, { error: "Choose a document." }); return true }
      json(response, 200, { blocks: await readLocalPreview(await resolveProjectPath(root, requested)) })
      return true
    }
    if (route === "export") {
      if (method !== "GET") { json(response, 405, { error: "Method not allowed" }); return true }
      const session = url.searchParams.get("session")
      const room = session ? rooms.find((candidate) => candidate.sessionId === session) : undefined
      const requested = url.searchParams.get("path")
      if (!room && !requested?.endsWith(".underleaf")) { json(response, 400, { error: "Choose a document to export." }); return true }
      const file = room?.path ?? await resolveProjectPath(root, requested!)
      // The export must hold everything typed so far.
      await rooms.find((candidate) => candidate.path === file)?.flush()
      const packed = await packUleaf(file)
      response.writeHead(200, {
        "Content-Type": "application/vnd.underleaf+zip",
        "Content-Disposition": `attachment; filename="${packed.fileName.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(packed.fileName)}`,
        "Content-Length": packed.bytes.byteLength,
        "Cache-Control": "no-store",
      })
      response.end(Buffer.from(packed.bytes))
      return true
    }
    if (method !== "POST") { json(response, 405, { error: "Method not allowed" }); return true }
    // Creating, opening, importing and moving documents: only pages this server served (or the app) may ask.
    if (!context.sameOrigin) { json(response, 403, { error: "Forbidden" }); return true }
    if (route === "import") {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of request) {
        size += (chunk as Buffer).byteLength
        if (size > MAX_ULEAF_BYTES) { json(response, 413, { error: "This file is larger than 200 MB." }); return true }
        chunks.push(chunk as Buffer)
      }
      const file = await importLocalDocument(root, new Uint8Array(Buffer.concat(chunks)))
      const session = await context.openFile(file)
      json(response, 201, { path: relative(file), url: `/live/${session.sessionId}` })
      return true
    }
    const body = await readJson(request)
    if (!body) { json(response, 400, { error: "Send a JSON object." }); return true }
    if (route === "files") {
      const title = typeof body.title === "string" ? body.title.slice(0, 200) : ""
      const file = await createLocalDocument(root, title, body.template)
      const session = await context.openFile(file)
      json(response, 201, { path: relative(file), url: `/live/${session.sessionId}` })
      return true
    }
    if (typeof body.path !== "string" || !body.path.endsWith(".underleaf")) { json(response, 400, { error: "Choose an .underleaf file." }); return true }
    const file = await resolveProjectPath(root, body.path)
    if (route === "rename") {
      const title = typeof body.title === "string" ? body.title.slice(0, 200) : ""
      const renamed = await renameLocalDocument(file, title, { renameFile: !openPaths.has(file) })
      json(response, 200, { title: title.trim() || "Untitled", path: relative(renamed) })
    } else if (route === "duplicate") {
      const copy = await duplicateLocalDocument(file)
      json(response, 201, { path: relative(copy) })
    } else if (route === "open") {
      const session = await context.openFile(file)
      json(response, 200, { url: `/live/${session.sessionId}` })
    } else if (route === "trash") {
      await trashLocalDocument(file)
      json(response, 200, { trashed: true })
    } else if (route === "restore") {
      await setTrashed(file, false)
      json(response, 200, { restored: true })
    } else {
      await context.closeFile(file)
      await deleteLocalDocument(file)
      json(response, 200, { deleted: true })
    }
    return true
  } catch (error) {
    if (error instanceof RuntimeError) {
      const status = error.code === "TARGET_NOT_FOUND" ? 404 : error.code === "FORBIDDEN" ? 403 : error.code === "CONFLICT" ? 409 : 400
      json(response, status, { error: error.message })
      return true
    }
    throw error
  }
}
