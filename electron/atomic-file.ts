export interface AtomicReplaceFileSystem {
  stat(filePath: string): Promise<{ mode: number }>
  chmod(filePath: string, mode: number): Promise<void>
  rename(sourcePath: string, destinationPath: string): Promise<void>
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
  await fs.rename(sourcePath, destinationPath)
}
