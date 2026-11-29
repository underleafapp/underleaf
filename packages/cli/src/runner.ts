import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import { AGENT_ERROR_CODES, type AgentErrorCode } from "@underleaf/contracts/agent/results"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { actorForCli, type CliCommandHandler, type CliIO } from "./context"
import { CliInputError, flagBoolean, flagValue, hasHelpOption, parseArguments, requestsJson, type ParsedArguments } from "./arguments"
import { documentCommands } from "./commands/documents"
import { connectClaude, connectCodex } from "./commands/connect"
import { underleafLauncher } from "./launcher"
import { runSetup } from "./commands/setup"
import { runUpdate, versionResult } from "./commands/update"
import { runTelemetry } from "./commands/telemetry"
import { defaultConfigDirectory } from "@underleaf/runtime-node/cache-directory"
import { TELEMETRY_NOTICE, telemetryStatus } from "@underleaf/runtime-node/telemetry/settings"
import { buildInfo } from "./distribution/build-info"
import { updateNotice } from "./distribution/update-notice"

/** Commands that manage the installation itself and need no document runtime. */
const STANDALONE_COMMANDS: Readonly<Record<string, (args: ParsedArguments) => Promise<Record<string, unknown>>>> = {
  setup: args => runSetup(args),
  update: args => runUpdate(args),
  version: async () => versionResult(),
  telemetry: args => runTelemetry(args),
  "telemetry on": args => runTelemetry(args),
  "telemetry off": args => runTelemetry(args),
}
import { renderCommands } from "./commands/render"
import { systemCommands } from "./commands/system"
import { workflowCommands } from "./commands/workflows"
import { redactBinary } from "./helpers"
import { cliHelp, formatCliHelp } from "./help"
import { cliGuide } from "./guide"
import { ZodError } from "zod"

export interface CliRunnerOptions {
  argv?: readonly string[]
  io?: CliIO
  runtime?: UnderleafAgentRuntime & { close?: () => Promise<void> }
  createRuntime?: (options: { projectRoot: string; source: "cli"; agentLauncher?: readonly string[]; editorTelemetry?: { installId: string; version: string }; editorPort?: number }) => Promise<UnderleafAgentRuntime & { close(): Promise<void> }>
  signal?: AbortSignal
}

/**
 * `open` tries the same port every time, so the page keeps one origin across
 * launches and its browser storage (tour progress, theme, panel layout) survives
 * a restart of the app. Taken → a free port. 4729 belongs to the MCP server.
 */
const OPEN_EDITOR_PORT = 4728

const COMMANDS: Readonly<Record<string, CliCommandHandler>> = {
  ...systemCommands,
  ...documentCommands,
  ...renderCommands,
  ...workflowCommands,
}

const EXIT_STATUS: Readonly<Record<AgentErrorCode, number>> = {
  INVALID_INPUT: 2,
  TARGET_REQUIRED: 2,
  TARGET_NOT_FOUND: 4,
  WRONG_TARGET: 4,
  FORBIDDEN: 3,
  CAPABILITY_UNAVAILABLE: 2,
  STALE_REVISION: 4,
  CONFLICT: 4,
  BUSY: 4,
  ASSET_MISSING: 4,
  RENDER_FAILED: 6,
  TIMEOUT: 7,
  CANCELLED: 8,
  COMMIT_UNKNOWN: 5,
  OPERATION_ID_REUSED: 4,
  DOCUMENT_INVALID: 4,
  STORAGE_UNAVAILABLE: 5,
  INTERNAL: 5,
}

function defaultIO(): CliIO {
  return {
    writeStdout: (text) => process.stdout.write(text),
    writeStderr: (text) => process.stderr.write(text),
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  }
}

function commandName(parsed: ParsedArguments): string {
  return parsed.command.join(" ")
}

function errorShape(error: unknown): { code: AgentErrorCode; message: string; retryable: boolean; recoveryAction?: string; details?: Record<string, unknown> } {
  if (error instanceof CliInputError) return { code: "INVALID_INPUT", message: error.message, retryable: false }
  if (error instanceof ZodError) {
    const issues = error.issues.slice(0, 50).map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message }))
    return { code: "INVALID_INPUT", message: issues.slice(0, 5).map((issue) => `${issue.path || "Input"}: ${issue.message}`).join("; "), retryable: false, details: { issues, truncated: error.issues.length > issues.length } }
  }
  if (error && typeof error === "object") {
    const value = error as { code?: unknown; message?: unknown; retryable?: unknown; recoveryAction?: unknown; details?: unknown }
    if (typeof value.code === "string" && AGENT_ERROR_CODES.includes(value.code as AgentErrorCode)) {
      return {
        code: value.code as AgentErrorCode,
        message: typeof value.message === "string" ? value.message : value.code,
        retryable: value.retryable === true,
        ...(typeof value.recoveryAction === "string" ? { recoveryAction: value.recoveryAction } : {}),
        ...(value.details && typeof value.details === "object" && !Array.isArray(value.details)
          ? { details: value.details as Record<string, unknown> }
          : {}),
      }
    }
    if ("code" in value && value.code === "ENOENT") return { code: "TARGET_NOT_FOUND", message: "The requested file or command was not found.", retryable: false }
    if ("code" in value && value.code === "EACCES") return { code: "FORBIDDEN", message: "Permission was denied by the operating system.", retryable: false }
    if ("code" in value && value.code === "ABORT_ERR") return { code: "CANCELLED", message: "The operation was cancelled.", retryable: false }
  }
  return { code: "INTERNAL", message: error instanceof Error ? error.message : "The command failed unexpectedly.", retryable: false }
}

/** Compact reads print their metadata as JSON, then the Markdown as plain text. */
function compactReadText(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const { markdown, content: _content, ...metadata } = value as Record<string, unknown>
  if ((value as { format?: unknown }).format !== "compact" || typeof markdown !== "string") return null
  return `${JSON.stringify(metadata, null, 2)}\n\n${markdown}`
}

function writeResult(io: CliIO, json: boolean, value: unknown): void {
  const compact = json ? null : compactReadText(value)
  if (compact !== null) {
    io.writeStdout(`${compact}\n`)
    return
  }
  const safe = redactBinary(value)
  const text = JSON.stringify(safe, null, json ? undefined : 2)
  io.writeStdout(`${text ?? "null"}\n`)
}

function writeError(io: CliIO, json: boolean, error: unknown): number {
  const normalized = errorShape(error)
  const result = {
    apiVersion: AGENT_API_VERSION,
    ok: false,
    error: {
      code: normalized.code,
      message: normalized.message,
      retryable: normalized.retryable,
      ...(normalized.recoveryAction ? { recoveryAction: normalized.recoveryAction } : {}),
      ...(normalized.details ? { details: normalized.details } : {}),
    },
  }
  if (json) io.writeStdout(`${JSON.stringify(result)}\n`)
  else io.writeStderr(`${normalized.message}\n`)
  return EXIT_STATUS[normalized.code]
}

function resultExitStatus(value: unknown): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0
  const result = value as Record<string, unknown>
  if (result.ok === false || result.success === false) {
    const error = result.error && typeof result.error === "object" && !Array.isArray(result.error)
      ? result.error as Record<string, unknown>
      : undefined
    return typeof error?.code === "string" && isAgentErrorCode(error.code)
      ? EXIT_STATUS[error.code]
      : EXIT_STATUS.INTERNAL
  }
  if (result.operation && typeof result.operation === "object" && !Array.isArray(result.operation)) {
    return resultExitStatus(result.operation)
  }
  if (result.status === "failed") return EXIT_STATUS.RENDER_FAILED
  if (result.status === "cancelled") return EXIT_STATUS.CANCELLED
  return 0
}

function wantsJson(args: ParsedArguments): boolean {
  return flagBoolean(args, "json")
}

async function runMcp(args: ParsedArguments, signal?: AbortSignal): Promise<void> {
  const rootPath = flagValue(args, "root") ?? process.cwd()
  const stateDirectory = flagValue(args, "state-directory")
  const tools = flagValue(args, "tools")
  if (tools !== undefined && tools !== "all" && tools !== "core") throw new CliInputError("--tools must be all or core.")
  const { runMcpServer } = await import("@underleaf/mcp-server/server")
  await runMcpServer({
    projectRoot: rootPath,
    ...(stateDirectory ? { stateDirectory } : {}),
    ...(tools ? { tools } : {}),
    ...(flagBoolean(args, "no-editor") ? { livePreview: false } : {}),
    ...(signal ? { signal } : {}),
  })
}

/** Run one CLI command without taking ownership of process exit. */
export async function runCli(options: CliRunnerOptions = {}): Promise<number> {
  const given = options.argv ?? process.argv.slice(2)
  // `underleaf` on its own in a terminal opens the app on this folder.
  const argv = guideTopicAsFlag(given.length === 0 && !options.io && process.stdin.isTTY && process.stdout.isTTY ? ["open"] : given)
  const io = options.io ?? defaultIO()
  const earlyJson = requestsJson(argv)

  if (argv.length === 1 && (argv[0] === "--version" || argv[0] === "-v")) {
    io.writeStdout(`${buildInfo().version}\n`)
    return 0
  }

  if (argv.length === 0 || hasHelpOption(argv)) {
    try {
      const help = cliHelp(argv)
      io.writeStdout(`${earlyJson ? JSON.stringify(help) : formatCliHelp(help)}\n`)
      return 0
    } catch (error) {
      return writeError(io, earlyJson, error)
    }
  }

  let args: ParsedArguments
  try {
    args = parseArguments(argv)
  } catch (error) {
    return writeError(io, earlyJson, error)
  }

  let json: boolean
  try {
    json = wantsJson(args)
  } catch (error) {
    return writeError(io, earlyJson, error)
  }

  if (args.command.join(" ") === "mcp serve") {
    try {
      await runMcp(args, options.signal)
      return 0
    } catch (error) {
      return writeError(io, json, error)
    }
  }

  if (args.command.join(" ") === "guide") {
    try {
      const guide = cliGuide(flagValue(args, "topic"))
      io.writeStdout(json ? `${JSON.stringify(guide)}\n` : `${guide.text}\n`)
      return 0
    } catch (error) {
      return writeError(io, json, error)
    }
  }

  const standaloneCommand = STANDALONE_COMMANDS[args.command.join(" ")]
  if (standaloneCommand) {
    try {
      writeResult(io, json, await standaloneCommand(args))
      return 0
    } catch (error) {
      return writeError(io, json, error)
    }
  }

  if (args.command.join(" ") === "connect codex" || args.command.join(" ") === "connect claude") {
    try {
      writeResult(io, json, await (args.command[1] === "claude" ? connectClaude(args) : connectCodex(args)))
      return 0
    } catch (error) {
      return writeError(io, json, error)
    }
  }

  const handler = COMMANDS[commandName(args)]
  if (!handler) return writeError(io, json, new CliInputError(`Command '${args.command.join(" ")}' is not available in this runtime.`))

  const projectRoot = flagValue(args, "root") ?? process.cwd()
  let ownedRuntime: (UnderleafAgentRuntime & { close?: () => Promise<void> }) | undefined
  try {
    // The editor `open` serves can start Claude Code or Codex, which need this CLI's MCP server.
    const opening = commandName(args) === "open"
    const agentLauncher = opening ? underleafLauncher() : undefined
    const editorTelemetry = opening && !options.runtime ? await editorAnalytics(io) : undefined
    const runtime = options.runtime ?? await (options.createRuntime ?? createNodeRuntime)({ projectRoot, source: "cli", ...(agentLauncher ? { agentLauncher } : {}), ...(editorTelemetry ? { editorTelemetry } : {}), ...(opening ? { editorPort: OPEN_EDITOR_PORT } : {}) })
    if (!options.runtime) ownedRuntime = runtime
    const actor = actorForCli(runtime)
    const result = await handler({ runtime, actor, io, args, ...(options.signal ? { signal: options.signal } : {}) })
    writeResult(io, json, result)
    if (!json && !options.io && process.stderr.isTTY) {
      const notice = await updateNotice()
      if (notice) io.writeStderr(`${notice}\n`)
    }
    return resultExitStatus(result)
  } catch (error) {
    return writeError(io, json, error)
  } finally {
    await ownedRuntime?.close?.().catch((error: unknown) => {
      io.writeStderr(`The runtime did not close cleanly: ${error instanceof Error ? error.message : "unknown error"}\n`)
    })
  }
}

/** The editor's analytics identity, when allowed; prints the notice the first time. */
async function editorAnalytics(io: CliIO): Promise<{ installId: string; version: string } | undefined> {
  try {
    const status = await telemetryStatus(defaultConfigDirectory())
    if (status.showNotice) io.writeStderr(`${TELEMETRY_NOTICE}\n`)
    return status.enabled ? { installId: status.installId, version: buildInfo().version } : undefined
  } catch {
    return undefined
  }
}

/** `underleaf guide <topic>` reads naturally; the grammar only has flags, so the topic becomes --topic. */
function guideTopicAsFlag(argv: readonly string[]): readonly string[] {
  const [first, second, ...rest] = argv
  if (first !== "guide" || second === undefined || second.startsWith("-")) return argv
  return [first, "--topic", second, ...rest]
}

export function isAgentErrorCode(value: string): value is AgentErrorCode {
  return AGENT_ERROR_CODES.includes(value as AgentErrorCode)
}
