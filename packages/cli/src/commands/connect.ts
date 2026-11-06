import { spawn } from "node:child_process"
import { mkdir, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { CliInputError, flagBoolean, flagValue, resolveCliPath, type ParsedArguments } from "../arguments"
import { UNDERLEAF_SKILL } from "./skill"
import { isStandaloneBinary } from "@underleaf/runtime-node/standalone"

const MAX_CAPTURED_OUTPUT = 64 * 1024

type AgentRunner = (args: readonly string[]) => Promise<{ stdout: string }>

export interface SkillStore {
  install(content: string): Promise<string>
  remove(): Promise<void>
  installed(): Promise<boolean>
}

export async function connectCodex(args: ParsedArguments, run: AgentRunner = agentRunner("codex", "Codex")): Promise<Record<string, unknown>> {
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

  const server = serverCommand(args)
  await run(["mcp", "add", "underleaf", "--", ...server.argv])
  return { name: "underleaf", configured: true, rootPath: server.rootPath }
}

/** Register with Claude Code at user scope so the server loads in every folder, not only the current project. */
export async function connectClaude(
  args: ParsedArguments,
  run: AgentRunner = agentRunner("claude", "Claude Code"),
  skills: SkillStore = claudeSkillStore(),
): Promise<Record<string, unknown>> {
  const remove = flagBoolean(args, "remove")
  const check = flagBoolean(args, "check")
  if (remove && check) throw new CliInputError("Choose either '--remove' or '--check'.")

  if (check) {
    let configured = false
    let scope: string | undefined
    try {
      const result = await run(["mcp", "get", "underleaf"])
      configured = true
      scope = /Scope:\s*(\w+)/.exec(result.stdout)?.[1]?.toLowerCase()
    } catch (error) {
      if (!(error instanceof AgentCommandError) || error.exitCode !== 1) throw error
    }
    return {
      name: "underleaf",
      configured,
      ...(scope ? { scope } : {}),
      skillInstalled: await skills.installed(),
      ...(scope && scope !== "user" ? { warning: `Underleaf is registered at ${scope} scope, so it only loads in one project. Run 'underleaf connect claude' to register it for every folder.` } : {}),
    }
  }

  if (remove) {
    await run(["mcp", "remove", "underleaf", "--scope", "user"])
    await skills.remove()
    return { name: "underleaf", configured: false, removed: true }
  }

  const server = serverCommand(args)
  // `claude mcp add` refuses to overwrite, so replace any earlier user-scope entry.
  await run(["mcp", "remove", "underleaf", "--scope", "user"]).catch((error: unknown) => {
    if (!(error instanceof AgentCommandError)) throw error
  })
  await run(["mcp", "add", "--scope", "user", "underleaf", "--", ...server.argv])
  const skillPath = flagBoolean(args, "no-skill") ? undefined : await skills.install(UNDERLEAF_SKILL)
  return {
    name: "underleaf",
    configured: true,
    scope: "user",
    rootPath: server.rootPath,
    ...(skillPath ? { skillPath } : {}),
  }
}

function serverCommand(args: ParsedArguments): { argv: string[]; rootPath: string } {
  const rootPath = resolveCliPath(flagValue(args, "root") ?? process.cwd())
  const explicitExecutable = process.env.UNDERLEAF_EXECUTABLE?.trim()
  const launcherCommand = process.env.UNDERLEAF_MCP_COMMAND?.trim()
  const launcherEntry = process.env.UNDERLEAF_MCP_ENTRY?.trim()
  let launcher: string[]
  if (explicitExecutable) {
    launcher = [resolve(explicitExecutable)]
  } else if (launcherCommand && launcherEntry) {
    launcher = [resolve(launcherCommand), resolve(launcherEntry)]
  } else if (isStandaloneBinary()) {
    // The single-file executable is the whole CLI; argv[1] is its embedded entry.
    launcher = [resolve(process.execPath)]
  } else {
    const entrypoint = process.argv[1]
    if (!process.execPath || !entrypoint) {
      throw new CliInputError("Run the installed Underleaf CLI or set UNDERLEAF_EXECUTABLE before connecting an agent.")
    }
    launcher = [resolve(process.execPath), resolve(entrypoint)]
  }
  const tools = flagValue(args, "tools")
  if (tools !== undefined && tools !== "all" && tools !== "core") throw new CliInputError("--tools must be all or core.")
  return { argv: [...launcher, "mcp", "serve", "--root", rootPath, ...(tools === "core" ? ["--tools", "core"] : [])], rootPath }
}

export function claudeSkillStore(): SkillStore {
  return skillStore(join(homedir(), ".claude", "skills", "underleaf"))
}

/** Codex reads user skills from `$CODEX_HOME/skills` (default `~/.codex/skills`). */
export function codexSkillStore(): SkillStore {
  return skillStore(join(process.env.CODEX_HOME?.trim() || join(homedir(), ".codex"), "skills", "underleaf"))
}

function skillStore(directory: string): SkillStore {
  const file = join(directory, "SKILL.md")
  return {
    async install(content) {
      await mkdir(directory, { recursive: true })
      await writeFile(file, content, "utf8")
      return file
    },
    async remove() {
      await rm(directory, { recursive: true, force: true })
    },
    async installed() {
      return stat(file).then((info) => info.isFile(), () => false)
    },
  }
}

function isUnderleafServerConfig(value: string): boolean {
  let parsed: unknown
  try { parsed = JSON.parse(value) as unknown } catch { throw new AgentOutputError() }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new AgentOutputError()
  const config = parsed as Record<string, unknown>
  const transport = config.transport
  if (config.name !== "underleaf" || !transport || typeof transport !== "object" || Array.isArray(transport)) {
    throw new AgentOutputError()
  }
  return true
}

function isMissingUnderleafConfig(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "CODEX_MCP_NOT_FOUND"
}

function agentRunner(executable: string, product: string): AgentRunner {
  return (args) => new Promise((resolveOutput, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(executable, [...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    } catch (error) {
      reject(missingExecutable(error, executable, product))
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
      reject(missingExecutable(error, executable, product))
    })
    child.once("close", (code) => {
      if (code === 0) resolveOutput({ stdout })
      else reject(new AgentCommandError(product, code, stderr))
    })
  })
}

function missingExecutable(error: unknown, executable: string, product: string): unknown {
  if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) return error
  return Object.assign(new Error(`The '${executable}' command was not found on PATH. Install ${product} or add it to PATH, then run this command again.`), {
    code: "CAPABILITY_UNAVAILABLE" as const,
    retryable: false,
    details: { executable },
  })
}

function appendBounded(current: string, next: string): string {
  const combined = current + next
  return combined.length <= MAX_CAPTURED_OUTPUT ? combined : combined.slice(-MAX_CAPTURED_OUTPUT)
}

class AgentCommandError extends Error {
  readonly code: "CODEX_MCP_NOT_FOUND" | "STORAGE_UNAVAILABLE"
  readonly retryable = false

  constructor(product: string, readonly exitCode: number | null, stderr: string) {
    const detail = stderr.trim().split(/\r?\n/).at(-1)
    const status = exitCode ?? "unknown status"
    super(detail ? `The ${product} MCP command failed (${status}): ${detail}` : `The ${product} MCP command failed (${status}).`)
    this.name = "AgentCommandError"
    this.code = exitCode === 1 && stderr.trim() === "Error: No MCP server named 'underleaf' found."
      ? "CODEX_MCP_NOT_FOUND"
      : "STORAGE_UNAVAILABLE"
  }
}

class AgentOutputError extends Error {
  readonly code = "STORAGE_UNAVAILABLE" as const
  readonly retryable = false
  constructor() {
    super("Codex returned an invalid MCP server configuration.")
    this.name = "AgentOutputError"
  }
}
