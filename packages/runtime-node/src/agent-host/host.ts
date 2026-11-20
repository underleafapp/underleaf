import { spawn, type ChildProcessByStdio } from "node:child_process"
import { access, constants, stat } from "node:fs/promises"
import path from "node:path"
import { createInterface } from "node:readline"
import type { Readable, Writable } from "node:stream"
import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentEvent, type LocalAgentId, type LocalAgentInfo, type LocalAgentRunRequest } from "@underleaf/contracts/agent/local-agent"
import { agentArguments, agentLineParser, agentPrompt } from "./agent-commands"

const STDERR_TAIL = 8 * 1024
const KILL_GRACE_MS = 5_000

export interface LocalAgentHost {
  /** The supported agents and whether each is installed. */
  list(): Promise<LocalAgentInfo[]>
  /**
   * Run one turn of a conversation on `file` and report its events. Resolves
   * after the process exits; the last event is always `done`. Aborting the
   * signal stops the agent.
   */
  run(request: Omit<LocalAgentRunRequest, "sessionId"> & { file: string }, emit: (event: LocalAgentEvent) => void, signal: AbortSignal): Promise<void>
}

export interface LocalAgentHostOptions {
  /** The folder the agent's Underleaf MCP server may touch. */
  root: string
  /** How to start this CLI (`[executable, ...entry]`); the MCP server runs as `<launcher> mcp serve`. */
  launcher: readonly string[]
  /** Where each agent's command is; defaults to a PATH lookup. */
  resolveCommand?: (agent: LocalAgentId) => Promise<string | undefined>
  env?: NodeJS.ProcessEnv
}

const COMMANDS: Readonly<Record<LocalAgentId, string>> = { claude: "claude", codex: "codex" }

/**
 * Runs Claude Code or Codex from the local editor, as the person's own CLI
 * with their own sign-in. Each request is one process: the prompt goes in on
 * stdin and its JSON output stream comes back as editor events. A follow-up
 * resumes the agent's own conversation by id.
 */
export function createLocalAgentHost(options: LocalAgentHostOptions): LocalAgentHost {
  const env = options.env ?? process.env
  const resolve = options.resolveCommand ?? ((agent: LocalAgentId) => findOnPath(COMMANDS[agent], env))
  const [launcher, ...entry] = options.launcher
  if (!launcher) throw new Error("The agent host needs the command that starts this CLI.")
  const mcp = { command: launcher, args: [...entry, "mcp", "serve", "--root", path.resolve(options.root), "--no-editor"] }

  return {
    async list() {
      return Promise.all(LOCAL_AGENT_IDS.map(async (id) => ({ id, name: LOCAL_AGENT_NAMES[id], available: (await resolve(id)) !== undefined })))
    },
    async run(request, emit, signal) {
      let finished = false
      const send = (event: LocalAgentEvent) => {
        if (finished) return
        if (event.type === "done") finished = true
        emit(event)
      }
      const executable = await resolve(request.agent)
      if (!executable) {
        send({ type: "done", ok: false, error: `${LOCAL_AGENT_NAMES[request.agent]} was not found on this computer. Install it and sign in, then try again.` })
        return
      }
      if (signal.aborted) { send({ type: "done", ok: false, cancelled: true }); return }

      let child: ChildProcessByStdio<Writable, Readable, Readable>
      try {
        child = spawn(executable, agentArguments(request.agent, { mcp, ...(request.resume ? { resume: request.resume } : {}) }), {
          cwd: path.dirname(request.file),
          env: childEnvironment(env),
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        })
      } catch (error) {
        send({ type: "done", ok: false, error: `${LOCAL_AGENT_NAMES[request.agent]} could not be started: ${error instanceof Error ? error.message : String(error)}` })
        return
      }

      let stderr = ""
      child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_TAIL) })
      const parse = agentLineParser(request.agent)
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
      lines.on("line", (line) => { for (const event of parse(line)) send(event) })

      let killTimer: ReturnType<typeof setTimeout> | undefined
      const stop = () => {
        child.kill("SIGTERM")
        killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS)
        killTimer.unref?.()
      }
      signal.addEventListener("abort", stop, { once: true })

      const exited = new Promise<{ code: number | null; error?: Error }>((resolveExit) => {
        child.once("error", (error) => resolveExit({ code: null, error }))
        child.once("close", (code) => resolveExit({ code }))
      })
      // The agent may exit before reading everything; that shows up as its exit status.
      child.stdin.on("error", () => undefined)
      child.stdin.end(agentPrompt(request, request.file))

      const { code, error } = await exited
      await new Promise<void>((resolveLines) => { if (child.stdout.readableEnded) resolveLines(); else lines.once("close", () => resolveLines()) })
      signal.removeEventListener("abort", stop)
      clearTimeout(killTimer)
      if (signal.aborted) { send({ type: "done", ok: false, cancelled: true }); return }
      if (error) { send({ type: "done", ok: false, error: `${LOCAL_AGENT_NAMES[request.agent]} could not be started: ${error.message}` }); return }
      const detail = stderr.trim().split(/\r?\n/).filter(Boolean).at(-1)
      send(code === 0 ? { type: "done", ok: true } : { type: "done", ok: false, error: detail ?? `${LOCAL_AGENT_NAMES[request.agent]} exited with status ${code ?? "unknown"}.` })
    },
  }
}

/**
 * Claude Code refuses to start inside another Claude Code session, which it
 * detects from these variables. The editor may have been opened from one, but
 * the agent it starts is a separate session.
 */
function childEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { CLAUDECODE: _session, CLAUDE_CODE_ENTRYPOINT: _entry, ...rest } = env
  return rest
}

/**
 * The first executable named `command` on PATH. On Windows only `.exe` and
 * `.com` count: a `.cmd` shim needs a shell, which would mangle the arguments.
 */
export async function findOnPath(command: string, env: NodeJS.ProcessEnv = process.env): Promise<string | undefined> {
  const windows = process.platform === "win32"
  const extensions = windows ? [".exe", ".com"] : [""]
  for (const directory of (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`)
      try {
        if (!(await stat(candidate)).isFile()) continue
        await access(candidate, windows ? constants.F_OK : constants.X_OK)
        return candidate
      } catch { /* keep looking */ }
    }
  }
  return undefined
}
