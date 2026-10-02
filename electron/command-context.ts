import { realpathSync } from "node:fs"
import path from "node:path"
import type { CodeRunManager } from "./code-run.ts"
import type { CodeRunService } from "./code-run-service.ts"
import type { CapabilityFileService } from "./file-service.ts"
import type { DesktopEventChannel, DesktopEventPayload } from "../src/lib/desktop-contract.ts"

export interface FileSystemPort {
  withFileLock?: <T>(filePath: string, operation: () => Promise<T>) => Promise<T>
  readFileText(filePath: string): Promise<string>
  writeFileText(filePath: string, data: string): Promise<void>
  /** Atomically replace destination with the fully-written source file. */
  replaceFile(sourcePath: string, destinationPath: string): Promise<void>
  /** Creates a new file and fails if it already exists. */
  writeFileTextExclusive?: (filePath: string, data: string) => Promise<void>
  /** Returns the names of regular files in the directory (no subdirectories). */
  listFileNames(dir: string): Promise<string[]>
  unlink(filePath: string): Promise<void>
  rm(filePath: string, options: { recursive: boolean; force: boolean }): Promise<void>
  mkdirSync(dir: string): void
  /** Stats a single path; resolves to null when the path does not exist. */
  stat(filePath: string): Promise<{ isFile: boolean } | null>
}

export interface DialogPort {
  hasWindow(): boolean
  /** Returns the picked path, or null when canceled / no window. */
  showOpenDialog(): Promise<string | null>
  /** Returns the picked path, or null when canceled / no window. */
  showSaveDialog(defaultPath: string): Promise<string | null>
}

export interface SystemPort {
  getPath(name: "documents" | "userData"): string
  shell: string
  openExternal(url: string): Promise<void>
  /** The user's macOS accent color as `#RRGGBB`, or the default when unavailable. */
  getAccentColor(): string
}

export interface PtyPort {
  isRunning(): boolean
  start(): void | Promise<void>
  stop(): void
  write(data: string): void
  resize(cols: number, rows: number): void
}

export interface UpdaterPort {
  checkForUpdates(): Promise<{ version: string | null } | null>
  downloadAndInstall(): Promise<void>
}

export interface ThemePort {
  setThemeSource(theme: ThemeSource): void
}

export interface MenuPort {
  setChecked(id: string, checked: boolean): void
}

export interface NotifierPort {
  show(title: string, body: string): void
}

export interface WindowPort {
  setExportProgress(active: boolean): void
  setAgentBadge(count: number): void
  showAndFocus(): void
}

export interface RecentsPort {
  list(): string[]
  push(path: string): void
  clear(): void
}

export interface OpenFilePort {
  /** Forwards a validated path to the renderer; queues it until the renderer is ready. */
  send(path: string): void
}

export interface CommandContext {
  fs: FileSystemPort
  /** Capability-scoped filesystem for new handlers; `fs` is legacy bridge compatibility. */
  fileService?: CapabilityFileService
  dialogs: DialogPort
  system: SystemPort
  pty: PtyPort
  runs: CodeRunManager
  /** New lifecycle-aware service; `runs` remains for legacy direct callers. */
  codeRuns?: CodeRunService
  send: <C extends DesktopEventChannel>(channel: C, payload?: DesktopEventPayload<C>) => void
  updater: UpdaterPort
  theme: ThemePort
  menu: MenuPort
  notifier: NotifierPort
  window: WindowPort
  recents: RecentsPort
  openFile: OpenFilePort
  authorizer: PathAuthorizer
  runsDir: string
}

export const THEME_SOURCES = ["light", "dark", "system"] as const
export type ThemeSource = (typeof THEME_SOURCES)[number]

/**
 * Resolves paths against the real filesystem before checking roots.  This is
 * kept in the command context module so every capability gets the same path
 * traversal and symlink policy without receiving unrelated ports.
 */
export class PathAuthorizer {
  private readonly authorized = new Set<string>()
  private readonly canonicalDocumentsDir: string
  private readonly canonicalUserDataDir: string

  constructor(
    documentsDir: string,
    userDataDir: string,
  ) {
    this.canonicalDocumentsDir = resolveExistingPath(documentsDir)
    this.canonicalUserDataDir = resolveExistingPath(userDataDir)
  }

  private resolve(target: string): string {
    const resolved = path.resolve(target)
    // Resolve the current filesystem topology on every check. Caching this
    // result lets an ancestor be replaced with a symlink after the first
    // authorization and would keep authorizing the old, in-root resolution.
    return resolveExistingPath(resolved)
  }

  isAuthorized(target: string): boolean {
    const canonical = this.resolve(target)
    if (this.authorized.has(canonical)) return true
    return isInside(this.canonicalDocumentsDir, canonical)
      || isInside(this.canonicalUserDataDir, canonical)
  }

  authorize(target: string): void {
    this.authorized.add(this.resolve(target))
  }

  require(args: Record<string, unknown> | undefined, key: string): string {
    const raw = args?.[key]
    if (typeof raw !== "string" || raw === "") {
      throw new Error(`Missing or invalid "${key}" argument`)
    }
    if (!this.isAuthorized(raw)) {
      throw new Error("Access denied: path is not inside Documents/Underleaf or user data")
    }
    return raw
  }
}

export function isInside(base: string, target: string): boolean {
  const b = path.resolve(base)
  const t = path.resolve(target)
  if (t === b) return true
  return t.startsWith(b + path.sep)
}

/** Resolve symlinks in the existing portion of a path, preserving a suffix
 * for new files that have not been created yet. */
function resolveExistingPath(target: string): string {
  const resolved = path.resolve(target)
  let current = resolved
  while (true) {
    try {
      const real = realpathSync.native(current)
      return path.join(real, path.relative(current, resolved))
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return resolved
      current = parent
    }
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
