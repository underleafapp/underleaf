import { createElectronDocumentFilePort } from "./electron-file-port"

export const UNDERLEAF_EXTENSION = ".underleaf"

/** Pure filename policy; it deliberately does not depend on node:path. */
export function documentFilename(title: string): string {
  const base = title
    .trim()
    .replace(/\.underleaf$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 120)
  return `${base || "Untitled"}${UNDERLEAF_EXTENSION}`
}

export function isUnderleafDocumentPath(value: string | null | undefined): value is string {
  return typeof value === "string" && value.toLowerCase().endsWith(UNDERLEAF_EXTENSION)
}

export function snapshotSidecarPath(filePath: string): string {
  return filePath.replace(/\.underleaf$/i, "") + ".underleaf.versions"
}

export function migrationBackupPath(filePath: string): string {
  return `${filePath}.schema-1.backup`
}

export function chooseDocumentPath(directory: string, title: string, existingPaths: readonly string[]): string {
  const normalizedDirectory = directory.replace(/[\\/]+$/, "")
  const existing = new Set(existingPaths.map((file) => file.toLocaleLowerCase()))
  const filename = documentFilename(title)
  const stem = filename.slice(0, -UNDERLEAF_EXTENSION.length)
  for (let suffix = 1; suffix <= 10_000; suffix += 1) {
    const candidate = suffix === 1
      ? `${normalizedDirectory}/${filename}`
      : `${normalizedDirectory}/${stem} (${suffix})${UNDERLEAF_EXTENSION}`
    if (!existing.has(candidate.toLocaleLowerCase())) return candidate
  }
  throw new Error("Could not choose an unused local document filename")
}

export interface ElectronDocumentPathPort {
  documentsDirectory(): Promise<string>
  list(directory: string): Promise<string[]>
}

/** Resolves desktop paths; callers do not need to know Electron or platform rules. */
export class ElectronDocumentPathService {
  constructor(private readonly port: ElectronDocumentPathPort = createElectronDocumentFilePort()) {}

  async documentsDirectory(): Promise<string> {
    return this.port.documentsDirectory()
  }

  async newDocumentPath(title: string): Promise<string> {
    const directory = await this.documentsDirectory()
    if (directory.trim() === "") throw new Error("Could not determine the desktop documents directory")
    const existing = await this.port.list(directory)
    return chooseDocumentPath(directory, title, Array.isArray(existing) ? existing : [])
  }

  snapshotPath(filePath: string): string {
    return snapshotSidecarPath(filePath)
  }

  migrationBackupPath(filePath: string): string {
    return migrationBackupPath(filePath)
  }
}
