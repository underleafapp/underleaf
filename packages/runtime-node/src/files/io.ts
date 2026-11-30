import { chmod, link, lstat, mkdir, open, rename, unlink } from "node:fs/promises"
import path from "node:path"
import { constants } from "node:fs"
import { createHash, randomUUID } from "node:crypto"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"
import { assertRegularFile } from "./paths"
import { withFileLock } from "./lock"

export const DEFAULT_FILE_LIMIT = 50 * 1024 * 1024
export function fileDigest(bytes: Uint8Array): string { return createHash("sha256").update(bytes).digest("hex") }

const WINDOWS_SHARING_CODES = ["EPERM", "EACCES", "EBUSY"] as const

/**
 * On Windows, opening a file another process is replacing, or replacing a
 * file another process has open, fails for a moment with EPERM, EACCES or
 * EBUSY. Job files are polled by `jobs status` while their worker writes
 * progress, so both sides retry those briefly (under 1.5 s in all) before
 * giving up. Other platforms never retry.
 */
export async function retryWindowsSharing<T>(work: () => Promise<T>, platform: NodeJS.Platform = process.platform): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await work() }
    catch (error) {
      if (platform !== "win32" || attempt >= 12 || !WINDOWS_SHARING_CODES.some(code => hasErrorCode(error, code))) throw error
      await new Promise(resolve => setTimeout(resolve, Math.min(10 * 2 ** attempt, 160)))
    }
  }
}

export async function readBoundedFile(file: string, maxBytes = DEFAULT_FILE_LIMIT, signal?: AbortSignal): Promise<Uint8Array> {
  checkAbort(signal)
  await assertRegularFile(file)
  const handle = await retryWindowsSharing(() => open(file, constants.O_RDONLY | constants.O_NOFOLLOW))
  try {
    const metadata = await handle.stat()
    if (!metadata.isFile() || metadata.size > maxBytes) throw new RuntimeError("INVALID_INPUT", `The file exceeds the ${maxBytes} byte limit or is not a regular file.`)
    const bytes = await handle.readFile({ signal })
    if (bytes.byteLength > maxBytes) throw new RuntimeError("INVALID_INPUT", "The file grew beyond the read limit.")
    checkAbort(signal)
    return bytes
  } finally { await handle.close() }
}

async function syncDirectory(directory: string): Promise<void> {
  if (process.platform === "win32") return
  const handle = await open(directory, "r")
  try { await handle.sync() } finally { await handle.close() }
}

export interface WriteFileOptions { overwrite?: boolean; expectedDigest?: string; signal?: AbortSignal }

/** Atomic filesystem publication boundary, injectable by repositories that need a controlled writer. */
export interface AtomicFilePublishPort {
  publishFileUnderLock(file: string, bytes: Uint8Array, options?: WriteFileOptions): Promise<string>
}

/** Publish a complete file; create uses a hard link to reject racing destination creation. */
export async function writeAtomicFile(file: string, bytes: Uint8Array, options: WriteFileOptions = {}): Promise<string> {
  await mkdir(path.dirname(file), { recursive: true })
  return withFileLock(file, () => publishFileUnderLock(file, bytes, options), { signal: options.signal })
}

/** Call only while holding this destination's lock, including its receipt journal. */
export async function publishFileUnderLock(file: string, bytes: Uint8Array, options: WriteFileOptions = {}): Promise<string> {
    checkAbort(options.signal)
    let exists = false
    let mode = 0o600
    try {
      const metadata = await lstat(file)
      if (!metadata.isFile() || metadata.isSymbolicLink()) throw new RuntimeError("INVALID_INPUT", "Output must be a regular file.")
      exists = true
      mode = metadata.mode
    } catch (error) { if (!hasErrorCode(error, "ENOENT")) throw error }
    if (exists && !options.overwrite && options.expectedDigest === undefined) throw new RuntimeError("CONFLICT", "The output already exists. Choose another path or explicitly allow replacement.")
    if (options.expectedDigest !== undefined) {
      if (!exists || fileDigest(await readBoundedFile(file, DEFAULT_FILE_LIMIT, options.signal)) !== options.expectedDigest) {
        throw new RuntimeError("STALE_REVISION", "The file changed after it was read. Read the current file before editing it.")
      }
    }
    const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`)
    let published = false
    try {
      const handle = await open(temporary, "wx", 0o600)
      try { await handle.writeFile(bytes); await handle.sync() } finally { await handle.close() }
      await chmod(temporary, mode)
      checkAbort(options.signal)
      if (options.expectedDigest !== undefined && fileDigest(await readBoundedFile(file, DEFAULT_FILE_LIMIT, options.signal)) !== options.expectedDigest) {
        throw new RuntimeError("STALE_REVISION", "An external writer changed this file before commit.")
      }
      if (exists) { await retryWindowsSharing(() => rename(temporary, file)); published = true }
      else { await link(temporary, file); published = true; await unlink(temporary) }
      await syncDirectory(path.dirname(file))
      return fileDigest(bytes)
    } catch (error) {
      if (published) throw new RuntimeError("COMMIT_UNKNOWN", "The file was published but durability confirmation failed. Read it before retrying.", { cause: error })
      if (hasErrorCode(error, "EEXIST")) throw new RuntimeError("CONFLICT", "Another writer created the output file.", { cause: error })
      throw error
    } finally {
      // A leftover temporary file never changes whether the destination committed.
      await unlink(temporary).catch(() => undefined)
    }
}

/** Default publisher for Node-backed repositories. */
export const nodeAtomicFilePublishPort: AtomicFilePublishPort = Object.freeze({ publishFileUnderLock })
