import { z } from "zod"

/**
 * The renderer/main-process boundary is deliberately described with runtime
 * schemas as well as TypeScript types.  The preload and main process both
 * consume this module, so adding an IPC command does not require keeping a
 * second list of argument and return types in sync.
 */

const noArgs = z.undefined()
const pathArgs = z.object({ path: z.string().min(1) })
const noResult = z.undefined()

export const DESKTOP_INVOKE_CHANNEL = "desktop:invoke" as const
export const DESKTOP_AUTH_LISTENER_READY_CHANNEL = "desktop:auth-listener-ready" as const

const codeRunArtifact = z.object({
  name: z.string(),
  dataUrl: z.string(),
})

const codeRunResult = z.object({
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number().finite(),
  artifacts: z.array(codeRunArtifact),
})

/** Schemas for every request/response on the desktop:invoke channel. */
export const DESKTOP_COMMAND_CONTRACT = {
  open_file_dialog: { args: noArgs, result: z.string().nullable() },
  save_file_dialog: {
    // Historically this optional dialog payload was normalized to `undefined`
    // for non-object values. Preserve that wire behavior while still giving
    // real object payloads a typed schema.
    args: z.preprocess(
      (value) => value == null || typeof value !== "object" || Array.isArray(value) ? undefined : value,
      z.object({ defaultName: z.string().optional() }).optional(),
    ),
    result: z.string().nullable(),
  },
  read_underleaf_file: { args: pathArgs, result: z.string() },
  write_underleaf_file: {
    args: z.object({ path: z.string().min(1), data: z.string(), expectedContent: z.string().optional(), exclusive: z.boolean().optional() }),
    result: noResult,
  },
  get_documents_dir: { args: noArgs, result: z.string() },
  list_directory: { args: pathArgs, result: z.array(z.string()) },
  create_directory: { args: pathArgs, result: noResult },
  move_file: {
    args: z.object({ source: z.string().min(1), destination: z.string().min(1) }),
    result: noResult,
  },
  delete_file: { args: pathArgs, result: noResult },
  start_terminal: { args: noArgs, result: noResult },
  write_terminal: { args: z.object({ data: z.string() }), result: noResult },
  // The terminal implementation intentionally retains its historical
  // coercion/clamping behavior.  Runtime values are therefore accepted here
  // and normalized by the capability handler, while the object shape remains
  // typed and whitelisted at the bridge boundary.
  resize_terminal: {
    args: z.object({ cols: z.unknown().optional(), rows: z.unknown().optional() }),
    result: noResult,
  },
  stop_terminal: { args: noArgs, result: noResult },
  run_code_block: {
    args: z.object({
      draftId: z.string().min(1),
      blockId: z.string().min(1),
      code: z.string(),
      language: z.string(),
      args: z.string(),
    }),
    result: z.object({ run_id: z.string(), file_path: z.string(), command: z.string() }),
  },
  kill_code_run: { args: noArgs, result: noResult },
  cleanup_code_block: {
    args: z.object({ draftId: z.string().min(1), blockId: z.string().min(1) }),
    result: noResult,
  },
  open_external: { args: z.object({ url: z.string().min(1) }), result: noResult },
  check_for_updates: {
    args: noArgs,
    result: z.object({ available: z.boolean(), version: z.string().nullable() }),
  },
  install_update: { args: noArgs, result: noResult },
  set_native_theme: {
    args: z.object({ theme: z.enum(["light", "dark", "system"]) }),
    result: noResult,
  },
  get_accent_color: { args: noArgs, result: z.string() },
  set_menu_state: {
    args: z.object({ state: z.record(z.string(), z.boolean()).refine((value) => Object.keys(value).length <= 64, "too many entries") }),
    result: noResult,
  },
  notify: {
    args: z.object({ title: z.string().min(1), body: z.string().min(1) }),
    result: noResult,
  },
  set_export_progress: { args: z.object({ active: z.boolean() }), result: noResult },
  set_agent_badge: { args: z.object({ count: z.number().int().nonnegative() }), result: noResult },
} as const

/** Schemas for events emitted from the main process to the renderer. */
export const DESKTOP_EVENT_CONTRACT = {
  "pty-output": z.string(),
  "pty-close": z.undefined(),
  "run-output": z.object({ run_id: z.string(), data: z.string() }),
  "run-result": codeRunResult.extend({ run_id: z.string(), language: z.string() }),
  "menu-action": z.string(),
  "open-file-request": z.string(),
  "auth-complete": z.object({ code: z.string(), state: z.string() }),
} as const

export type DesktopCommand = keyof typeof DESKTOP_COMMAND_CONTRACT
export type DesktopEventChannel = keyof typeof DESKTOP_EVENT_CONTRACT

export type DesktopCommandArgs<C extends DesktopCommand> = z.infer<
  (typeof DESKTOP_COMMAND_CONTRACT)[C]["args"]
>

export type DesktopCommandResult<C extends DesktopCommand> = z.infer<
  (typeof DESKTOP_COMMAND_CONTRACT)[C]["result"]
>

export type DesktopEventPayload<C extends DesktopEventChannel> = z.infer<
  (typeof DESKTOP_EVENT_CONTRACT)[C]
>

export const DESKTOP_COMMANDS = Object.keys(DESKTOP_COMMAND_CONTRACT) as DesktopCommand[]
export const DESKTOP_EVENT_CHANNELS = Object.keys(DESKTOP_EVENT_CONTRACT) as DesktopEventChannel[]

/** Alias used by boundary tooling that treats commands/events as one IPC API. */
export const DESKTOP_IPC_CONTRACT = DESKTOP_COMMAND_CONTRACT

export function isDesktopCommand(value: unknown): value is DesktopCommand {
  return typeof value === "string" && value in DESKTOP_COMMAND_CONTRACT
}

export function isDesktopEventChannel(value: unknown): value is DesktopEventChannel {
  return typeof value === "string" && value in DESKTOP_EVENT_CONTRACT
}

function formatSchemaIssues(issues: z.ZodIssue[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? ` (${issue.path.join(".")})` : ""
      return `${issue.message}${path}`
    })
    .join(", ")
}

function formatCommandArgumentError(command: DesktopCommand, issues: z.ZodIssue[]): string {
  // Keep established command-level diagnostics stable while moving validation
  // ahead of capability code. This is useful to renderer error handling and
  // avoids exposing Zod's internal wording as a public IPC API.
  if (command === "read_underleaf_file" || command === "list_directory" || command === "create_directory" || command === "delete_file") {
    return `Missing or invalid "path" argument`
  }
  if (command === "set_native_theme") return `Missing or invalid "theme" argument`
  return `Invalid arguments for "${command}": ${formatSchemaIssues(issues)}`
}

export function parseDesktopCommandArgs<C extends DesktopCommand>(
  command: C,
  value: unknown,
): DesktopCommandArgs<C> {
  const result = DESKTOP_COMMAND_CONTRACT[command].args.safeParse(value)
  if (!result.success) {
    throw new Error(formatCommandArgumentError(command, result.error.issues))
  }
  return result.data as DesktopCommandArgs<C>
}

export function parseDesktopCommandResult<C extends DesktopCommand>(
  command: C,
  value: unknown,
): DesktopCommandResult<C> {
  const result = DESKTOP_COMMAND_CONTRACT[command].result.safeParse(value)
  if (!result.success) {
    throw new Error(`Invalid result for "${command}": ${formatSchemaIssues(result.error.issues)}`)
  }
  return result.data as DesktopCommandResult<C>
}

export function parseDesktopEventPayload<C extends DesktopEventChannel>(
  channel: C,
  value: unknown,
): DesktopEventPayload<C> {
  const result = DESKTOP_EVENT_CONTRACT[channel].safeParse(value)
  if (!result.success) {
    throw new Error(`Invalid payload for "${channel}": ${formatSchemaIssues(result.error.issues)}`)
  }
  return result.data as DesktopEventPayload<C>
}
