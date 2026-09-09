import { randomUUID } from "node:crypto"
import { realpathSync } from "node:fs"
import path from "node:path"
import { formatRunCommand, sanitizeFileName } from "./runner.ts"
import { slugifyFileName } from "../src/lib/code-runners.ts"
import type { CodeRunManager } from "./code-run.ts"

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export interface FileSystemPort {
  readFileText(filePath: string): Promise<string>
  writeFileText(filePath: string, data: string): Promise<void>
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

export const THEME_SOURCES = ["light", "dark", "system"] as const
export type ThemeSource = (typeof THEME_SOURCES)[number]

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

export class PathAuthorizer {
  private readonly authorized = new Set<string>()
  private readonly canonicalDocumentsDir: string
  private readonly canonicalUserDataDir: string
  private readonly pathCache = new Map<string, string>()

  constructor(
    documentsDir: string,
    userDataDir: string,
  ) {
    this.canonicalDocumentsDir = resolveExistingPath(documentsDir)
    this.canonicalUserDataDir = resolveExistingPath(userDataDir)
  }

  private resolve(target: string): string {
    const resolved = path.resolve(target)
    let cached = this.pathCache.get(resolved)
    if (cached === undefined) {
      cached = resolveExistingPath(resolved)
      this.pathCache.set(resolved, cached)
    }
    return cached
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

export interface CommandContext {
  fs: FileSystemPort
  dialogs: DialogPort
  system: SystemPort
  pty: PtyPort
  runs: CodeRunManager
  send: (channel: string, payload?: unknown) => void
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

export function isInside(base: string, target: string): boolean {
  const b = path.resolve(base)
  const t = path.resolve(target)
  if (t === b) return true
  return t.startsWith(b + path.sep)
}

/** Fallback accent color (macOS default blue) used when the system value is unavailable. */
export const DEFAULT_ACCENT = "#0a84ff"

const ACCENT_HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/**
 * Normalizes the value from `systemPreferences.getAccentColor()` (a hex string,
 * possibly with alpha) into a plain `#RRGGBB` color. Returns `DEFAULT_ACCENT`
 * for any value that is not a well-formed hex color, including the boolean the
 * API can return on other platforms.
 */
export function normalizeAccentColor(input: unknown): string {
  if (typeof input !== "string") return DEFAULT_ACCENT
  const match = input.trim().match(ACCENT_HEX)
  if (!match) return DEFAULT_ACCENT
  let hex = match[1].toLowerCase()
  if (hex.length === 3) {
    hex = hex.split("").map((c) => c + c).join("")
  }
  if (hex.length === 8) {
    hex = hex.slice(0, 6)
  }
  return `#${hex}`
}

export async function openFileDialog(ctx: CommandContext): Promise<string | null> {
  if (!ctx.dialogs.hasWindow()) return null
  const picked = await ctx.dialogs.showOpenDialog()
  if (picked === null) return null
  ctx.authorizer.authorize(picked)
  return picked
}

export async function saveFileDialog(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<string | null> {
  const rawName = args?.defaultName
  const baseName = typeof rawName === "string" ? path.basename(rawName.trim()) : ""
  const defaultName = baseName !== "" && baseName !== "." && baseName !== ".."
    ? baseName
    : "Untitled.underleaf"
  if (!ctx.dialogs.hasWindow()) return null
  const picked = await ctx.dialogs.showSaveDialog(
    path.join(ctx.system.getPath("documents"), "Underleaf", defaultName),
  )
  if (picked === null) return null
  ctx.authorizer.authorize(picked)
  return picked
}

export async function readUnderleafFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<string> {
  const filePath = ctx.authorizer.require(args, "path")
  try {
    return await ctx.fs.readFileText(filePath)
  } catch (err) {
    throw new Error(`Failed to read file: ${errorMessage(err)}`)
  }
}

export async function writeUnderleafFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const filePath = ctx.authorizer.require(args, "path")
  const data = args?.data
  if (typeof data !== "string") {
    throw new Error('Missing or invalid "data" argument')
  }
  try {
    await ctx.fs.writeFileText(filePath, data)
  } catch (err) {
    throw new Error(`Failed to write file: ${errorMessage(err)}`)
  }
}

export function getDocumentsDir(ctx: CommandContext): string {
  const dir = path.join(ctx.system.getPath("documents"), "Underleaf")
  ctx.fs.mkdirSync(dir)
  return dir
}

export async function listDirectory(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<string[]> {
  const dir = ctx.authorizer.require(args, "path")
  let names: string[]
  try {
    names = await ctx.fs.listFileNames(dir)
  } catch {
    return []
  }
  return names
    .filter((name): name is string => typeof name === "string")
    .filter((name) => name.toLowerCase().endsWith(".underleaf"))
    .map((name) => path.join(dir, name))
}

export async function createDirectory(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const dirPath = ctx.authorizer.require(args, "path")
  try {
    ctx.fs.mkdirSync(dirPath)
  } catch (err) {
    throw new Error(`Failed to create directory: ${errorMessage(err)}`)
  }
}

export async function moveFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const sourcePath = ctx.authorizer.require(args, "source")
  const destPath = ctx.authorizer.require(args, "destination")
  const sourceVersions = sourcePath.replace(/\.underleaf$/, "") + ".underleaf.versions"
  const destVersions = destPath.replace(/\.underleaf$/, "") + ".underleaf.versions"
  try {
    if (await ctx.fs.stat(destPath)) {
      throw new Error("destination already exists")
    }
    // Check both destinations before touching either source. Otherwise a
    // sidecar collision could leave the primary file moved while its version
    // history remains at the old path.
    const sourceVersionsStat = await ctx.fs.stat(sourceVersions)
    if (sourceVersionsStat && sourceVersionsStat.isFile && await ctx.fs.stat(destVersions)) {
      throw new Error("destination version sidecar already exists")
    }
    const data = await ctx.fs.readFileText(sourcePath)
    if (ctx.fs.writeFileTextExclusive) {
      await ctx.fs.writeFileTextExclusive(destPath, data)
    } else {
      // Test/fallback ports may not expose an exclusive primitive. Production
      // uses writeFileTextExclusive, which closes the check/write race.
      await ctx.fs.writeFileText(destPath, data)
    }
    await ctx.fs.unlink(sourcePath)

    // Also move version sidecar if exists
    if (sourceVersionsStat && sourceVersionsStat.isFile) {
      const vData = await ctx.fs.readFileText(sourceVersions)
      if (ctx.fs.writeFileTextExclusive) {
        await ctx.fs.writeFileTextExclusive(destVersions, vData)
      } else {
        await ctx.fs.writeFileText(destVersions, vData)
      }
      await ctx.fs.unlink(sourceVersions)
    }
  } catch (err) {
    throw new Error(`Failed to move file: ${errorMessage(err)}`)
  }
}

export async function deleteFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const filePath = ctx.authorizer.require(args, "path")
  try {
    await ctx.fs.unlink(filePath)
  } catch (err) {
    throw new Error(`Failed to delete file: ${errorMessage(err)}`)
  }
}

export async function openExternal(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const raw = args?.url
  if (typeof raw !== "string" || raw === "") {
    throw new Error('Missing or invalid "url" argument')
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`Invalid URL: ${raw}`)
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Blocked non-http(s) URL: ${raw}`)
  }
  await ctx.system.openExternal(parsed.toString())
}

export async function startTerminal(ctx: CommandContext): Promise<void> {
  await ctx.pty.start()
}

export function stopTerminal(ctx: CommandContext): void {
  ctx.pty.stop()
}

export function writeTerminal(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const data = args?.data
  if (typeof data !== "string") {
    throw new Error('Missing or invalid "data" argument')
  }
  if (!ctx.pty.isRunning()) {
    throw new Error("Terminal is not running")
  }
  ctx.pty.write(data)
}

const MAX_TERMINAL_DIMENSION = 1000

export function resizeTerminal(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const clamp = (value: unknown): number => {
    const num = Number(value)
    if (!num || !Number.isFinite(num)) return NaN
    return Math.min(MAX_TERMINAL_DIMENSION, Math.max(1, Math.floor(num)))
  }
  const cols = clamp(args?.cols)
  const rows = clamp(args?.rows)
  if (!ctx.pty.isRunning()) {
    throw new Error("Terminal is not running")
  }
  ctx.pty.resize(
    Number.isFinite(cols) ? cols : 80,
    Number.isFinite(rows) ? rows : 24,
  )
}

export function setNativeTheme(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const theme = args?.theme
  if (typeof theme !== "string" || !THEME_SOURCES.includes(theme as ThemeSource)) {
    throw new Error('Missing or invalid "theme" argument (expected "light", "dark", or "system")')
  }
  ctx.theme.setThemeSource(theme as ThemeSource)
}

export function getAccentColor(ctx: CommandContext): string {
  return ctx.system.getAccentColor()
}

const MAX_MENU_STATE_KEYS = 64

export function parseMenuState(
  args: Record<string, unknown> | undefined,
): Record<string, boolean> | Error {
  const raw = args?.state
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return new Error('Missing or invalid "state" argument (expected an object of item id → boolean)')
  }
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > MAX_MENU_STATE_KEYS) {
    return new Error(`Too many menu state entries (max ${MAX_MENU_STATE_KEYS})`)
  }
  const state: Record<string, boolean> = Object.create(null)
  for (const [id, checked] of entries) {
    if (id === "") return new Error("Menu state contains an empty item id")
    if (typeof checked !== "boolean") {
      return new Error(`Menu item "${id}" must be a boolean`)
    }
    state[id] = checked
  }
  return state
}

export function setMenuState(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const state = parseMenuState(args)
  if (state instanceof Error) throw state
  for (const [id, checked] of Object.entries(state)) {
    ctx.menu.setChecked(id, checked)
  }
}

const MAX_NOTIFY_TITLE_LENGTH = 64
const MAX_NOTIFY_BODY_LENGTH = 256

export function notify(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const title = args?.title
  const body = args?.body
  if (typeof title !== "string" || title.trim() === "") {
    throw new Error('Missing or invalid "title" argument')
  }
  if (typeof body !== "string" || body.trim() === "") {
    throw new Error('Missing or invalid "body" argument')
  }
  const trimmedTitle = title.trim().slice(0, MAX_NOTIFY_TITLE_LENGTH)
  const trimmedBody = body.trim().slice(0, MAX_NOTIFY_BODY_LENGTH)
  ctx.notifier.show(trimmedTitle, trimmedBody)
}

export function setExportProgress(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  if (typeof args?.active !== "boolean") {
    throw new Error('Missing or invalid "active" argument (expected a boolean)')
  }
  ctx.window.setExportProgress(args.active)
}

export function setAgentBadge(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const count = args?.count
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
    throw new Error('Missing or invalid "count" argument (expected a non-negative integer)')
  }
  ctx.window.setAgentBadge(count)
}

export const DEFAULT_RUN_TIMEOUT_MS = 60_000

export interface RunCodeBlockOutcome {
  run_id: string
  file_path: string
  command: string
}

function runWorkspaceFor(
  ctx: CommandContext,
  draftId: unknown,
  blockId: string,
): { dir: string; name: string } {
  if (typeof draftId !== "string" || draftId.trim() === "") throw new Error('Missing or invalid "draftId" argument')
  const draftSlug = slugifyFileName(draftId.trim())
  const name = slugifyFileName(blockId)
  return { dir: path.join(ctx.runsDir, draftSlug, name), name }
}

export function runCodeBlock(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): RunCodeBlockOutcome {
  if (typeof args?.blockId !== "string" || args.blockId.trim() === "") throw new Error('Missing or invalid "blockId" argument')
  const blockId = sanitizeFileName(args.blockId)
  const code = args?.code
  const language = args?.language
  const argString = args?.args
  if (typeof code !== "string" || typeof language !== "string" || typeof argString !== "string") {
    throw new Error('Missing or invalid "code"/"language"/"args" arguments')
  }

  const workspace = runWorkspaceFor(ctx, args?.draftId, blockId)
  const { filePath, command } = formatRunCommand(language, code, argString, workspace.dir, workspace.name)
  const runId = randomUUID()
  ctx.runs.start({
    runId,
    cwd: workspace.dir,
    command,
    shell: ctx.system.shell,
    timeoutMs: DEFAULT_RUN_TIMEOUT_MS,
    onOutput: (chunk) => {
      ctx.send("run-output", { run_id: runId, data: Buffer.from(chunk, "utf8").toString("base64") })
    },
    onResult: async (result) => {
      // The result already contains self-contained artifact data URLs.  Clean
      // the private execution directory before reporting completion so a
      // closed editor, navigation, or another run cannot leave source files
      // and generated artifacts behind.  Waiting also prevents a new run for
      // this block from racing an old recursive removal.
      await cleanupCodeBlock(ctx, { draftId: args?.draftId, blockId })
      ctx.send("run-result", { run_id: runId, language, ...result })
    },
  })
  return { run_id: runId, file_path: filePath, command }
}

export function killCodeBlockRun(ctx: CommandContext): void {
  ctx.runs.kill()
}

export async function cleanupCodeBlock(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  if (typeof args?.blockId !== "string" || args.blockId.trim() === "") throw new Error('Missing or invalid "blockId" argument')
  const blockId = sanitizeFileName(args.blockId)
  const blockDir = runWorkspaceFor(ctx, args?.draftId, blockId).dir
  try {
    await ctx.fs.rm(blockDir, { recursive: true, force: true })
  } catch (err) {
    throw new Error(`Failed to clean up code block: ${errorMessage(err)}`)
  }
}

export async function checkForUpdates(
  ctx: CommandContext,
): Promise<{ available: boolean; version: string | null }> {
  try {
    const result = await ctx.updater.checkForUpdates()
    if (!result) {
      return { available: false, version: null }
    }
    return { available: true, version: result.version }
  } catch (err) {
    throw new Error(`Failed to check for updates: ${errorMessage(err)}`)
  }
}

export async function installUpdate(ctx: CommandContext): Promise<void> {
  try {
    await ctx.updater.downloadAndInstall()
  } catch (err) {
    throw new Error(`Failed to install update: ${errorMessage(err)}`)
  }
}

export const COMMANDS = new Set([
  "open_file_dialog",
  "save_file_dialog",
  "read_underleaf_file",
  "write_underleaf_file",
  "get_documents_dir",
  "list_directory",
  "create_directory",
  "move_file",
  "delete_file",
  "start_terminal",
  "write_terminal",
  "resize_terminal",
  "stop_terminal",
  "run_code_block",
  "kill_code_run",
  "cleanup_code_block",
  "open_external",
  "check_for_updates",
  "install_update",
  "set_native_theme",
  "get_accent_color",
  "set_menu_state",
  "notify",
  "set_export_progress",
  "set_agent_badge",
])

export async function dispatch(
  ctx: CommandContext,
  cmd: string,
  args: Record<string, unknown> | undefined,
): Promise<unknown> {
  switch (cmd) {
    case "open_file_dialog":
      return openFileDialog(ctx)
    case "save_file_dialog":
      return saveFileDialog(ctx, args)
    case "read_underleaf_file":
      return readUnderleafFile(ctx, args)
    case "write_underleaf_file":
      return writeUnderleafFile(ctx, args)
    case "get_documents_dir":
      return getDocumentsDir(ctx)
    case "list_directory":
      return listDirectory(ctx, args)
    case "create_directory":
      return createDirectory(ctx, args)
    case "move_file":
      return moveFile(ctx, args)
    case "delete_file":
      return deleteFile(ctx, args)
    case "start_terminal":
      return startTerminal(ctx)
    case "write_terminal":
      writeTerminal(ctx, args)
      return undefined
    case "resize_terminal":
      resizeTerminal(ctx, args)
      return undefined
    case "stop_terminal":
      stopTerminal(ctx)
      return undefined
    case "run_code_block":
      return runCodeBlock(ctx, args)
    case "kill_code_run":
      killCodeBlockRun(ctx)
      return undefined
    case "cleanup_code_block":
      return cleanupCodeBlock(ctx, args)
    case "open_external":
      return openExternal(ctx, args)
    case "check_for_updates":
      return checkForUpdates(ctx)
    case "install_update":
      return installUpdate(ctx)
    case "set_native_theme":
      setNativeTheme(ctx, args)
      return undefined
    case "get_accent_color":
      return getAccentColor(ctx)
    case "set_menu_state":
      setMenuState(ctx, args)
      return undefined
    case "notify":
      notify(ctx, args)
      return undefined
    case "set_export_progress":
      setExportProgress(ctx, args)
      return undefined
    case "set_agent_badge":
      setAgentBadge(ctx, args)
      return undefined
    default:
      throw new Error(`Unknown command: ${cmd}`)
  }
}
