import {
  DESKTOP_COMMANDS,
  parseDesktopCommandArgs,
  parseDesktopCommandResult,
  isDesktopCommand,
  type DesktopCommand,
  type DesktopCommandArgs,
  type DesktopCommandResult,
} from "../src/lib/desktop-contract.ts"
import type { CommandContext } from "./command-context.ts"
import {
  createDirectory,
  deleteFile,
  getDocumentsDir,
  listDirectory,
  moveFile,
  readUnderleafFile,
  writeUnderleafFile,
} from "./commands/files.ts"
import { openFileDialog, saveFileDialog } from "./commands/dialogs.ts"
import {
  cleanupCodeBlock,
  DEFAULT_RUN_TIMEOUT_MS,
  killCodeBlockRun,
  runCodeBlock,
} from "./commands/code.ts"
import { openExternal } from "./commands/external.ts"
import { checkForUpdates, installUpdate } from "./commands/updates.ts"
import {
  resizeTerminal,
  startTerminal,
  stopTerminal,
  writeTerminal,
} from "./commands/terminal.ts"
import {
  DEFAULT_ACCENT,
  getAccentColor,
  normalizeAccentColor,
  setNativeTheme,
} from "./commands/appearance.ts"
import { parseMenuState, setMenuState } from "./commands/menus.ts"
import { notify } from "./commands/notifications.ts"
import { setAgentBadge, setExportProgress } from "./commands/window.ts"

// Keep this file intentionally small: capability implementations live under
// electron/commands/, while this registry is the only dispatch table. The
// whitelist is derived from registry keys instead of being maintained as a
// second hand-written list.
export const commandRegistry = {
  open_file_dialog: openFileDialog,
  save_file_dialog: saveFileDialog,
  read_underleaf_file: readUnderleafFile,
  write_underleaf_file: writeUnderleafFile,
  get_documents_dir: (ctx: CommandContext) => getDocumentsDir(ctx),
  list_directory: listDirectory,
  create_directory: createDirectory,
  move_file: moveFile,
  delete_file: deleteFile,
  start_terminal: (ctx: CommandContext) => startTerminal(ctx),
  write_terminal: writeTerminal,
  resize_terminal: resizeTerminal,
  stop_terminal: (ctx: CommandContext) => stopTerminal(ctx),
  run_code_block: runCodeBlock,
  kill_code_run: (ctx: CommandContext) => killCodeBlockRun(ctx),
  cleanup_code_block: cleanupCodeBlock,
  open_external: openExternal,
  check_for_updates: (ctx: CommandContext) => checkForUpdates(ctx),
  install_update: (ctx: CommandContext) => installUpdate(ctx),
  set_native_theme: setNativeTheme,
  get_accent_color: (ctx: CommandContext) => getAccentColor(ctx),
  set_menu_state: setMenuState,
  notify,
  set_export_progress: setExportProgress,
  set_agent_badge: setAgentBadge,
} as const

// A compile-time guard catches a command that was added to the shared
// contract without a capability handler (or vice versa).
const _registryMatchesContract: Record<DesktopCommand, unknown> = commandRegistry
void _registryMatchesContract

// Expose a string set for existing diagnostics/tests while deriving its
// contents from the typed registry above.
export const COMMANDS: ReadonlySet<string> = new Set(Object.keys(commandRegistry))

export async function dispatch<C extends DesktopCommand>(
  ctx: CommandContext,
  cmd: C,
  args: DesktopCommandArgs<C>,
): Promise<DesktopCommandResult<C>>
export async function dispatch(
  ctx: CommandContext,
  cmd: DesktopCommand,
  args: unknown,
): Promise<unknown>
export async function dispatch(
  ctx: CommandContext,
  cmd: string,
  args: Record<string, unknown> | undefined,
): Promise<unknown>
export async function dispatch(
  ctx: CommandContext,
  cmd: string,
  args: unknown,
): Promise<unknown> {
  if (!isDesktopCommand(cmd) || !COMMANDS.has(cmd)) {
    throw new Error(`Unknown command: ${cmd}`)
  }

  // This validation happens before a capability handler receives any input.
  // Main-process IPC calls and direct test callers therefore share exactly
  // the same boundary behavior.
  const parsedArgs = parseDesktopCommandArgs(cmd, args)
  const handler = commandRegistry[cmd] as (ctx: CommandContext, args: unknown) => unknown
  const result = await handler(ctx, parsedArgs)
  return parseDesktopCommandResult(cmd, result)
}

// Transitional exports keep existing capability-focused imports stable while
// callers migrate to the capability modules directly.
export {
  createDirectory,
  deleteFile,
  getDocumentsDir,
  listDirectory,
  moveFile,
  openFileDialog,
  readUnderleafFile,
  saveFileDialog,
  writeUnderleafFile,
  cleanupCodeBlock,
  killCodeBlockRun,
  runCodeBlock,
  checkForUpdates,
  installUpdate,
  openExternal,
  resizeTerminal,
  startTerminal,
  stopTerminal,
  writeTerminal,
  DEFAULT_ACCENT,
  DEFAULT_RUN_TIMEOUT_MS,
  getAccentColor,
  normalizeAccentColor,
  notify,
  parseMenuState,
  setAgentBadge,
  setExportProgress,
  setMenuState,
  setNativeTheme,
}
export type {
  CommandContext,
  FileSystemPort,
  DialogPort,
  SystemPort,
  PtyPort,
  UpdaterPort,
  ThemePort,
  MenuPort,
  NotifierPort,
  WindowPort,
  RecentsPort,
  OpenFilePort,
  ThemeSource,
} from "./command-context.ts"
export type { CapabilityFileService, FileCapability } from "./file-service.ts"
export { PathAuthorizer, isInside, THEME_SOURCES } from "./command-context.ts"
export type { RunCodeBlockOutcome } from "./commands/code.ts"

// Keep the contract's ordered names available to contract tests and tooling.
export { DESKTOP_COMMANDS }
