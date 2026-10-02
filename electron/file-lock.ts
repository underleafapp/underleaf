import * as fs from "node:fs/promises"
import path from "node:path"
import { randomUUID } from "node:crypto"

/** Cooperating app instances share a filesystem lock, including on macOS. */
export async function withFileLock<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
  const lockPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.lock`)
  const marker = `owner-${process.pid}-${randomUUID()}`
  const markerPath = path.join(lockPath, marker)
  const deadline = Date.now() + 5_000
  for (;;) {
    try {
      await fs.mkdir(lockPath)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
      try {
        const owners = await fs.readdir(lockPath)
        let removedOwner = false
        for (const owner of owners) {
          const pid = Number(/^owner-(\d+)-/.exec(owner)?.[1])
          if (Number.isInteger(pid) && pid > 0) {
            try { process.kill(pid, 0) } catch (cause) {
              // Remove only this dead owner's unique marker. A competing
              // reclaimer must never recursively remove a newly acquired lock.
              if ((cause as NodeJS.ErrnoException).code === "ESRCH") {
                try { await fs.unlink(path.join(lockPath, owner)); removedOwner = true } catch { /* Another reclaimer removed this marker. */ }
              }
            }
          }
        }
        if (removedOwner || (owners.length === 0 && Date.now() - (await fs.stat(lockPath)).mtimeMs > 60_000)) {
          await fs.rmdir(lockPath).catch(() => undefined) // succeeds only if still empty
        }
      } catch { /* An owner may still be installing its marker or releasing. */ }
      if (Date.now() >= deadline) throw new Error("This document is being saved by another process. Try again.")
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
  try {
    await fs.writeFile(markerPath, "", { flag: "wx" })
    // A paused creator may resume after its empty directory was reclaimed.
    // Only the sole published owner may enter the critical section.
    const owners = await fs.readdir(lockPath)
    if (owners.length !== 1 || owners[0] !== marker) throw new Error("Document lock ownership changed. Try again.")
    return await operation()
  } finally {
    await fs.unlink(markerPath).catch(() => undefined)
    await fs.rmdir(lockPath).catch(() => undefined)
  }
}
