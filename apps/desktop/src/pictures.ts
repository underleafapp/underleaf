/**
 * Pictures of first pages for the home screen's cards. Each is the page as it prints (print.ts), taken
 * when a document's window closes and, for one changed elsewhere (an agent, the command line, another
 * computer), when its card is first seen. They are kept in the app's own folder, named after the file and
 * when it changed, and made one at a time so a full library never slows the computer down.
 */
import { createHash } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { app } from "electron"
import { firstPage } from "./print"

const WIDTH = 480
/** Enough blocks to fill any first page; a long document is not laid out whole for its picture. */
const FIRST_BLOCKS = 40
/** Larger files (pictures written into the document) keep the words-only card. */
const MAX_BYTES = 40 * 1024 * 1024
const MAX_KEPT = 800

interface Subject {
  /** What the picture is of, the same each time. */
  key: string
  /** Changes when the picture must be taken again. */
  stamp: string
  read(): Promise<{ title: string; document: Record<string, unknown>; documentPath: string }>
}

const folder = () => path.join(app.getPath("userData"), "page-pictures")
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 24)
const fileFor = (subject: Subject) => path.join(folder(), `${hash(subject.key)}-${hash(subject.stamp)}.jpg`)
const dataUrl = (bytes: Buffer) => `data:image/jpeg;base64,${bytes.toString("base64")}`

function kept(subject: Subject): Buffer | null {
  try {
    return readFileSync(fileFor(subject))
  } catch {
    return null
  }
}

function forget(key: string): void {
  const prefix = `${hash(key)}-`
  for (const name of names()) if (name.startsWith(prefix)) rmSync(path.join(folder(), name), { force: true })
}

function names(): string[] {
  try {
    return readdirSync(folder())
  } catch {
    return []
  }
}

function keep(subject: Subject, bytes: Buffer): void {
  mkdirSync(folder(), { recursive: true })
  forget(subject.key)
  writeFileSync(fileFor(subject), bytes)
  const all = names()
  if (all.length <= MAX_KEPT) return
  const oldest = all.map((name) => ({ name, at: statSync(path.join(folder(), name)).mtimeMs })).sort((a, b) => a.at - b.at)
  for (const { name } of oldest.slice(0, all.length - MAX_KEPT)) rmSync(path.join(folder(), name), { force: true })
}

/** The part of a document its first page needs; one with a table of contents is needed whole. */
export function firstBlocks(document: Record<string, unknown>): Record<string, unknown> {
  const content = Array.isArray(document.content) ? document.content as { type?: unknown }[] : []
  const start = content.slice(0, FIRST_BLOCKS)
  if (start.length === content.length || start.some((block) => block?.type === "toc")) return document
  return { ...document, content: start }
}

let last: Promise<unknown> = Promise.resolve()

/** The picture as a data URL; null when there is none to show or nobody waits for it any more. */
async function pictureOf(subject: Subject, wanted: () => boolean): Promise<string | null> {
  const have = kept(subject)
  if (have) return dataUrl(have)
  const next = last.then(async () => {
    // Another card, or the window that just closed, may have asked for the same one.
    const now = kept(subject)
    if (now) return dataUrl(now)
    if (!wanted()) return null
    const { title, document, documentPath } = await subject.read()
    const bytes = await firstPage({ title, document: firstBlocks(document), documentPath }, WIDTH)
    keep(subject, bytes)
    return dataUrl(bytes)
  })
  last = next.catch(() => undefined)
  return next
}

/** A document file's first page. */
export async function documentPicture(file: string, wanted: () => boolean): Promise<string | null> {
  const { size, mtimeMs } = statSync(file)
  if (size > MAX_BYTES) return null
  return pictureOf({
    key: file,
    stamp: `${mtimeMs}:${size}`,
    read: async () => {
      const document = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
      return { title: String(document.title ?? "Untitled"), document, documentPath: file }
    },
  }, wanted)
}

/** A template's first page, taken again with each version of the app or of the template. */
export function templatePicture(id: string, made: { title: string; document: Record<string, unknown> }, wanted: () => boolean): Promise<string | null> {
  // Its blocks get new ids each time it is made; everything else is the template.
  const same = JSON.stringify([made.title, made.document.publishing, made.document.content], (name, value: unknown) => (name === "id" ? undefined : value))
  return pictureOf({
    key: `template:${id}`,
    stamp: `${app.getVersion()}:${same}`,
    read: async () => ({ ...made, documentPath: path.join(folder(), "template.underleaf") }),
  }, wanted)
}

/** The document is deleted for good: so is its picture. */
export const forgetPicture = (file: string): void => forget(file)
