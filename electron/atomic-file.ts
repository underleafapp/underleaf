import path from "node:path"

export interface AtomicReplaceFileSystem {
  stat(filePath: string): Promise<{ mode: number }>
  chmod(filePath: string, mode: number): Promise<void>
  rename(sourcePath: string, destinationPath: string): Promise<void>
  open?: (filePath: string, flags: string) => Promise<{ sync(): Promise<void>; close(): Promise<void> }>
}

function isMissingFile(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT")
}

/** Replace a file atomically without widening an existing document's mode. */
export async function replaceFilePreservingMode(
  fs: AtomicReplaceFileSystem,
  sourcePath: string,
  destinationPath: string,
): Promise<void> {
  let destinationMode: number | undefined
  try {
    destinationMode = (await fs.stat(destinationPath)).mode
  } catch (error) {
    if (!isMissingFile(error)) throw error
  }
  if (destinationMode !== undefined) await fs.chmod(sourcePath, destinationMode)
  if (fs.open) {
    const handle = await fs.open(sourcePath, "r")
    try { await handle.sync() } finally { await handle.close() }
  }
  await fs.rename(sourcePath, destinationPath)
  if (fs.open) {
    const directory = await fs.open(path.dirname(destinationPath), "r")
    try { await directory.sync() } finally { await directory.close() }
  }
}
