import { spawn } from "node:child_process"
import { resolve } from "node:path"
import { CliInputError, flagBoolean, flagValue, type ParsedArguments } from "../arguments"

const MAX_CAPTURED_OUTPUT = 64 * 1024

type CodexRunner = (args: readonly string[]) => Promise<{ stdout: string }>

export async function connectCodex(args: ParsedArguments, run: CodexRunner = runCodex): Promise<Record<string, unknown>> {
  const remove = flagBoolean(args, "remove")
  const check = flagBoolean(args, "check")
  if (remove && check) throw new CliInputError("Choose either '--remove' or '--check'.")

  if (check) {
    let configured = false
    try {
      const result = await run(["mcp", "get", "underleaf", "--json"])
      configured = isUnderleafServerConfig(result.stdout)
    } catch (error) {
      if (!isMissingUnderleafConfig(error)) throw error
    }
    return { name: "underleaf", configured }
  }

  if (remove) {
    await run(["mcp", "remove", "underleaf"])
    return { name: "underleaf", configured: false, removed: true }
  }

  const rootPath = resolve(flagValue(args, "root") ?? process.cwd())
  const live = flagBoolean(args, "live")
  const explicitExecutable = process.env.UNDERLEAF_EXECUTABLE?.trim()
  const launcherCommand = process.env.UNDERLEAF_MCP_COMMAND?.trim()
  const launcherEntry = process.env.UNDERLEAF_MCP_ENTRY?.trim()
  let command: string
  let commandArgs: string[]
  if (explicitExecutable) {
    command = resolve(explicitExecutable)
    commandArgs = []
  } else if (launcherCommand && launcherEntry) {
    command = resolve(launcherCommand)
    commandArgs = [resolve(launcherEntry)]
  } else {
    const entrypoint = process.argv[1]
    if (!process.execPath || !entrypoint) {
      throw new CliInputError("Run the installed Underleaf CLI or set UNDERLEAF_EXECUTABLE before registering Codex.")
    }
    command = resolve(process.execPath)
    commandArgs = [resolve(entrypoint)]
  }
  await run(["mcp", "add", "underleaf", "--", command, ...commandArgs, "mcp", "serve", "--root", rootPath, ...(live ? ["--live"] : [])])
  return { name: "underleaf", configured: true, rootPath, ...(live ? { live: true } : {}) }
}

function isUnderleafServerConfig(value: string): boolean {
  let parsed: unknown
  try { parsed = JSON.parse(value) as unknown } catch { throw new CodexOutputError() }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new CodexOutputError()
  const config = parsed as Record<string, unknown>
  const transport = config.transport
  if (config.name !== "underleaf" || !transport || typeof transport !== "object" || Array.isArray(transport)) {
    throw new CodexOutputError()
  }
  return true
}

function isMissingUnderleafConfig(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "CODEX_MCP_NOT_FOUND"
}

function runCodex(args: readonly string[]): Promise<{ stdout: string }> {
  return new Promise((resolveOutput, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn("codex", [...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    } catch (error) {
      reject(error)
      return
    }

    let stdout = ""
    let stderr = ""
    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout = appendBounded(stdout, chunk.toString("utf8"))
    })
    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr = appendBounded(stderr, chunk.toString("utf8"))
    })
    child.once("error", (error) => {
      reject(error)
    })
    child.once("close", (code) => {
      if (code === 0) resolveOutput({ stdout })
      else reject(new CodexCommandError(code, stderr))
    })
  })
}

function appendBounded(current: string, next: string): string {
  const combined = current + next
  return combined.length <= MAX_CAPTURED_OUTPUT ? combined : combined.slice(-MAX_CAPTURED_OUTPUT)
}

class CodexCommandError extends Error {
  readonly code: "CODEX_MCP_NOT_FOUND" | "STORAGE_UNAVAILABLE"
  readonly retryable = false

  constructor(exitCode: number | null, stderr: string) {
    const detail = stderr.trim().split(/\r?\n/).at(-1)
    super(detail ? `The Codex MCP command failed (${exitCode ?? "unknown status"}): ${detail}` : `The Codex MCP command failed (${exitCode ?? "unknown status"}).`)
    this.name = "CodexCommandError"
    this.code = exitCode === 1 && stderr.trim() === "Error: No MCP server named 'underleaf' found."
      ? "CODEX_MCP_NOT_FOUND"
      : "STORAGE_UNAVAILABLE"
  }
}

class CodexOutputError extends Error {
  readonly code = "STORAGE_UNAVAILABLE" as const
  readonly retryable = false
  constructor() {
    super("Codex returned an invalid MCP server configuration.")
    this.name = "CodexOutputError"
  }
}
