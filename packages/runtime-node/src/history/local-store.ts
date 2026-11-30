import path from "node:path"
import { appendFile, mkdir, readdir, unlink } from "node:fs/promises"
import { z } from "zod"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { fileDigest, publishFileUnderLock, readBoundedFile, writeAtomicFile } from "../files/io"
import { withFileLock } from "../files/lock"
import { RuntimeError, hasErrorCode } from "../errors"

/**
 * Local version history for one document file, kept beside it in
 * `.<name>.history/`: one content-addressed copy per distinct state in
 * `objects/`, and an ordered list of versions in `log.jsonl`. It needs no
 * account or network, and survives the file being edited by other tools.
 */

const AUTHOR_SCHEMA = z.object({ type: z.enum(["person", "agent", "unknown"]), name: z.string().max(200).optional() }).strict()
export type LocalVersionAuthor = z.infer<typeof AUTHOR_SCHEMA>

const ENTRY_SCHEMA = z.object({
  version: z.number().int().positive(),
  createdAt: z.string(),
  /** Digest of the file bytes this version was recorded from. */
  fileDigest: z.string(),
  /** Name of the stored copy in `objects/`. */
  object: z.string().regex(/^[a-f0-9]{64}$/),
  author: AUTHOR_SCHEMA,
  summary: z.string().max(500),
  operationId: z.string().max(128).optional(),
  label: z.string().max(500).optional(),
  /** Editor saves fold into one version per session; this is when it began. */
  sessionStartedAt: z.string().optional(),
}).strict()
export type LocalVersionEntry = z.infer<typeof ENTRY_SCHEMA>

export const LOCAL_HISTORY_LIMIT = 1000
export const EDITOR_SESSION_MS = 10 * 60 * 1000

export function historyDirectory(file: string): string {
  return path.join(path.dirname(file), `.${path.basename(file)}.history`)
}
const logFile = (file: string) => path.join(historyDirectory(file), "log.jsonl")
const objectFile = (file: string, object: string) => path.join(historyDirectory(file), "objects", `${object}.json`)
const encode = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)

async function readLog(file: string): Promise<LocalVersionEntry[]> {
  let text: string
  try { text = new TextDecoder().decode(await readBoundedFile(logFile(file))) }
  catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw error }
  const entries: LocalVersionEntry[] = []
  for (const line of text.split("\n")) {
    if (!line.trim()) continue
    // A torn final line (a crash mid-append) is skipped, not fatal.
    try {
      const parsed = ENTRY_SCHEMA.safeParse(JSON.parse(line))
      if (parsed.success) entries.push(parsed.data)
    } catch { /* skip */ }
  }
  return entries
}

async function storeObject(file: string, bytes: Uint8Array): Promise<string> {
  const object = fileDigest(bytes)
  try { await writeAtomicFile(objectFile(file, object), bytes) }
  catch (error) { if (!(error instanceof RuntimeError && error.code === "CONFLICT")) throw error }
  return object
}

/** Call while holding the log's lock. */
async function rewriteLog(file: string, entries: LocalVersionEntry[]): Promise<void> {
  const text = entries.map(entry => JSON.stringify(entry)).join("\n") + (entries.length ? "\n" : "")
  await publishFileUnderLock(logFile(file), new TextEncoder().encode(text), { overwrite: true })
}

async function removeUnreferenced(file: string, entries: LocalVersionEntry[]): Promise<void> {
  const keep = new Set(entries.map(entry => entry.object))
  const directory = path.join(historyDirectory(file), "objects")
  let names: string[]
  try { names = await readdir(directory) } catch { return }
  for (const name of names) {
    const object = name.replace(/\.json$/, "")
    if (name.endsWith(".json") && !keep.has(object)) await unlink(path.join(directory, name)).catch(() => undefined)
  }
}

export interface RecordVersionInput {
  /** The bytes now on disk. */
  bytes: Uint8Array
  author: LocalVersionAuthor
  summary: string
  operationId?: string
  label?: string
  /** The file's state just before this write, recorded first if history lacks it. */
  previous?: { bytes: Uint8Array; fileDigest: string }
  /** Fold into the latest version when it is part of the same editor session. */
  coalesce?: boolean
  now?: Date
}

/** Append a version. Never throws for a write that already committed: callers catch. */
export async function recordLocalVersion(file: string, input: RecordVersionInput): Promise<LocalVersionEntry | null> {
  await mkdir(path.join(historyDirectory(file), "objects"), { recursive: true, mode: 0o700 })
  return withFileLock(logFile(file), async () => {
    const entries = await readLog(file)
    const now = input.now ?? new Date()
    const next = () => (entries[entries.length - 1]?.version ?? 0) + 1
    const appended: LocalVersionEntry[] = []
    const append = async (entry: Omit<LocalVersionEntry, "version" | "object">, bytes: Uint8Array) => {
      const full = ENTRY_SCHEMA.parse({ ...entry, version: next(), object: await storeObject(file, bytes) })
      entries.push(full)
      appended.push(full)
      return full
    }

    const last = entries[entries.length - 1]
    if (input.previous && last?.fileDigest !== input.previous.fileDigest) {
      await append({
        createdAt: now.toISOString(),
        fileDigest: input.previous.fileDigest,
        author: { type: "unknown" },
        summary: last ? "Changed outside Underleaf" : "Before the first tracked change",
      }, input.previous.bytes)
    }
    const digest = fileDigest(input.bytes)
    const head = entries[entries.length - 1]
    if (head?.fileDigest === digest && !input.label) return head

    const sessionStart = head?.sessionStartedAt ? Date.parse(head.sessionStartedAt) : Number.NaN
    if (input.coalesce && head && appended.length === 0 && head.sessionStartedAt && head.summary === input.summary
      && head.author.type === input.author.type && now.getTime() - sessionStart <= EDITOR_SESSION_MS) {
      const replaced: LocalVersionEntry = { ...head, createdAt: now.toISOString(), fileDigest: digest, object: await storeObject(file, input.bytes) }
      entries[entries.length - 1] = replaced
      await rewriteLog(file, entries)
      await removeUnreferenced(file, entries)
      return replaced
    }

    const recorded = await append({
      createdAt: now.toISOString(),
      fileDigest: digest,
      author: input.author,
      summary: input.summary,
      ...(input.operationId ? { operationId: input.operationId } : {}),
      ...(input.label ? { label: input.label } : {}),
      ...(input.coalesce ? { sessionStartedAt: now.toISOString() } : {}),
    }, input.bytes)

    if (entries.length > LOCAL_HISTORY_LIMIT) {
      // Drop the oldest unlabelled versions first; labelled checkpoints stay.
      let excess = entries.length - LOCAL_HISTORY_LIMIT
      const kept = entries.filter(entry => entry.label || excess-- <= 0)
      await rewriteLog(file, kept)
      await removeUnreferenced(file, kept)
    } else {
      await appendFile(logFile(file), appended.map(entry => JSON.stringify(entry)).join("\n") + "\n", { mode: 0o600 })
    }
    return recorded
  })
}

export async function listLocalVersions(file: string): Promise<LocalVersionEntry[]> {
  return (await readLog(file)).reverse()
}

/**
 * The document exactly as it was when the file had this digest, if history kept it. Versions are
 * stored by the digest of their bytes, and the bytes are checked again, so this never returns a
 * near match.
 */
export async function readLocalObject(file: string, digest: string): Promise<UnderleafDocument | undefined> {
  if (!/^[0-9a-f]{64}$/.test(digest)) return undefined
  let bytes: Uint8Array
  try { bytes = await readBoundedFile(objectFile(file, digest)) } catch { return undefined }
  if (fileDigest(bytes) !== digest) return undefined
  try {
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(JSON.parse(new TextDecoder().decode(bytes)))
    return parsed.success ? parsed.data : undefined
  } catch { return undefined }
}

/** Digests of every version history keeps for this file, for resolving a short revision exactly. */
export async function listStoredDigests(file: string): Promise<string[]> {
  try { return (await readdir(path.join(historyDirectory(file), "objects"))).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5)) }
  catch { return [] }
}

export async function readLocalVersion(file: string, version: number): Promise<{ entry: LocalVersionEntry; document: UnderleafDocument }> {
  const entry = (await readLog(file)).find(value => value.version === version)
  if (!entry) throw new RuntimeError("TARGET_NOT_FOUND", `Version ${version} does not exist in this file's history.`)
  let bytes: Uint8Array
  try { bytes = await readBoundedFile(objectFile(file, entry.object)) }
  catch (error) {
    if (hasErrorCode(error, "ENOENT")) throw new RuntimeError("STORAGE_UNAVAILABLE", `The stored copy of version ${version} is missing.`)
    throw error
  }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(JSON.parse(new TextDecoder().decode(bytes)))
  if (!parsed.success) throw new RuntimeError("DOCUMENT_INVALID", `The stored copy of version ${version} is not a valid document.`)
  return { entry, document: parsed.data }
}

export const encodeDocument = (document: UnderleafDocument) => encode(document)
