import { mkdir, readdir, rmdir, stat, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"

export interface FileLockOptions { signal?: AbortSignal; timeoutMs?: number; onCleanupError?: (error: unknown) => void }

async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  checkAbort(signal)
  await new Promise<void>((resolve, reject) => {
    const finish = () => { signal?.removeEventListener("abort", abort); resolve() }
    const timer = setTimeout(finish, ms)
    const abort = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(new RuntimeError("CANCELLED", "Waiting for the document lock was cancelled.")) }
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
  })
}

async function reclaimDeadOwners(lockPath: string): Promise<void> {
  try {
    const owners = await readdir(lockPath)
    let removed = false
    for (const owner of owners) {
      const pid = Number(/^owner-(\d+)-/.exec(owner)?.[1])
      if (!Number.isInteger(pid) || pid <= 0) continue
      try { process.kill(pid, 0) } catch (error) {
        if (!hasErrorCode(error, "ESRCH")) continue
        try { await unlink(path.join(lockPath, owner)); removed = true } catch (cause) {
          if (!hasErrorCode(cause, "ENOENT")) throw cause
        }
      }
    }
    if (removed || (owners.length === 0 && Date.now() - (await stat(lockPath)).mtimeMs > 60_000)) {
      try { await rmdir(lockPath) } catch (error) {
        if (!hasErrorCode(error, "ENOTEMPTY") && !hasErrorCode(error, "ENOENT")) throw error
      }
    }
  } catch (error) { if (!hasErrorCode(error, "ENOENT")) throw error }
}

/** The same directory/owner protocol is used by the CLI and desktop writers. */
export async function withFileLock<T>(file: string, operation: () => Promise<T>, options: FileLockOptions = {}): Promise<T> {
  const lockPath = path.join(path.dirname(file), `.${path.basename(file)}.lock`)
  const marker = `owner-${process.pid}-${randomUUID()}`
  const markerPath = path.join(lockPath, marker)
  const deadline = Date.now() + (options.timeoutMs ?? 5_000)
  for (;;) {
    checkAbort(options.signal)
    try { await mkdir(lockPath); break } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to acquire the document lock.", { cause: error })
      await reclaimDeadOwners(lockPath)
      if (Date.now() >= deadline) throw new RuntimeError("BUSY", "Another process is using this document. Try again.", { retryable: true })
      await pause(25, options.signal)
    }
  }
  try {
    await writeFile(markerPath, "", { flag: "wx", mode: 0o600 })
    const owners = await readdir(lockPath)
    if (owners.length !== 1 || owners[0] !== marker) throw new RuntimeError("BUSY", "Document lock ownership changed. Try again.", { retryable: true })
    checkAbort(options.signal)
    return await operation()
  } finally {
    // Cleanup must not turn a successful commit into an apparent failed write.
    const report = options.onCleanupError ?? (() => process.emitWarning("An Underleaf document lock could not be released. A later attempt may need lock recovery."))
    try { await unlink(markerPath) } catch (error) { if (!hasErrorCode(error, "ENOENT")) report(error) }
    try { await rmdir(lockPath) } catch (error) { if (!hasErrorCode(error, "ENOENT") && !hasErrorCode(error, "ENOTEMPTY")) report(error) }
  }
}
