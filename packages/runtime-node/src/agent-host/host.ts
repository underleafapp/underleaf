import { spawn, type ChildProcessByStdio } from "node:child_process"
import { access, constants, mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"
import type { Readable, Writable } from "node:stream"
import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentEvent, type LocalAgentId, type LocalAgentInfo, type LocalAgentModel, type LocalAgentRunRequest } from "@underleaf/contracts/agent/local-agent"
import { launchCommand, npmShimScript, windowsExtraPath } from "./windows-shim"
import { agentModels, pickModel } from "./agent-models"
import { agentArguments, agentLineParser, agentPrompt, completionArguments, completionResult } from "./agent-commands"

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
  /**
   * One answer to one prompt, with no tools and no document access: the
   * editor's inline AI. Uses `agent` when given, else the first one installed.
   */
  complete(request: { agent?: LocalAgentId; prompt: string }, signal: AbortSignal): Promise<string>
}

export interface LocalAgentHostOptions {
  /** The folder the agent's Underleaf MCP server may touch. */
  root: string
  /** How to start this CLI (`[executable, ...entry]`); the MCP server runs as `<launcher> mcp serve`. */
  launcher: readonly string[]
  /** Where each agent's command is; defaults to a PATH lookup. */
  resolveCommand?: (agent: LocalAgentId) => Promise<string | undefined>
  env?: NodeJS.ProcessEnv
  /** The models each agent offers; defaults to reading its own setup (`agentModels`). */
  models?: (agent: LocalAgentId) => Promise<LocalAgentModel[]>
}

const COMMANDS: Readonly<Record<LocalAgentId, string>> = { claude: "claude", codex: "codex" }
const COMPLETION_TIMEOUT_MS = 180_000

/**
 * Runs Claude or Codex from the local editor, as the person's own CLI
 * with their own sign-in. Each request is one process: the prompt goes in on
 * stdin and its JSON output stream comes back as editor events. A follow-up
 * resumes the agent's own conversation by id.
 */
export function createLocalAgentHost(options: LocalAgentHostOptions): LocalAgentHost {
  const env = options.env ?? process.env
  const resolve = options.resolveCommand ?? ((agent: LocalAgentId) => findOnPath(COMMANDS[agent], env))
  const [launcher, ...entry] = options.launcher
  if (!launcher) throw new Error("The agent host needs the command that starts this CLI.")
  const commandLine = (executable: string) => launchCommand(executable, () => findOnPath("node", env))
  const models = options.models ?? ((agent: LocalAgentId) => agentModels(agent, env))
  const mcp = { command: launcher, args: [...entry, "mcp", "serve", "--root", path.resolve(options.root), "--no-editor"] }

  return {
    async list() {
      return Promise.all(LOCAL_AGENT_IDS.map(async (id) => ({ id, name: LOCAL_AGENT_NAMES[id], available: (await resolve(id)) !== undefined, models: await models(id) })))
    },
    async complete(request, signal) {
      let agent = request.agent
      let executable = agent ? await resolve(agent) : undefined
      if (!agent) {
        for (const id of LOCAL_AGENT_IDS) {
          executable = await resolve(id)
          if (executable) { agent = id; break }
        }
      }
      if (!agent || !executable) {
        throw new AgentUnavailableError(agent
          ? `${LOCAL_AGENT_NAMES[agent]} was not found on this computer. Install it and sign in, then try again.`
          : "AI needs Claude or Codex on this computer. Install one and sign in, then try again.")
      }
      // An empty folder, so the agent picks up no project instructions or files.
      const scratch = await mkdtemp(path.join(tmpdir(), "underleaf-ai-"))
      try {
        const command = await commandLine(executable)
        if (!command) throw new AgentUnavailableError(`${LOCAL_AGENT_NAMES[agent]} could not be started: Node.js was not found on PATH.`)
        const output = await runToCompletion(command, completionArguments(agent), request.prompt, scratch, childEnvironment(env), signal)
        return completionResult(agent, output, LOCAL_AGENT_NAMES[agent])
      } finally {
        await rm(scratch, { recursive: true, force: true }).catch(() => undefined)
      }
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
      const command = await commandLine(executable)
      if (!command) {
        send({ type: "done", ok: false, error: `${LOCAL_AGENT_NAMES[request.agent]} could not be started: Node.js was not found on PATH.` })
        return
      }
      const [program, ...prefix] = command
      const picked = pickModel(await models(request.agent), request.model, request.effort)

      let child: ChildProcessByStdio<Writable, Readable, Readable>
      try {
        child = spawn(program, [...prefix, ...agentArguments(request.agent, { mcp, ...(request.resume ? { resume: request.resume } : {}), ...picked })], {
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

export class AgentUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AgentUnavailableError"
  }
}

/** Run a command to exit with `input` on stdin; resolves stdout, rejects with the last stderr line. */
function runToCompletion([program, ...prefix]: readonly [string, ...string[]], args: readonly string[], input: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<string> {
  return new Promise((resolveRun, rejectRun) => {
    if (signal.aborted) { rejectRun(new Error("Cancelled.")); return }
    let child: ChildProcessByStdio<Writable, Readable, Readable>
    try {
      child = spawn(program, [...prefix, ...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    } catch (error) {
      rejectRun(error instanceof Error ? error : new Error(String(error)))
      return
    }
    const stdout: Buffer[] = []
    let stderr = ""
    child.stdout.on("data", (chunk: Buffer) => { stdout.push(chunk) })
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_TAIL) })
    const stop = () => { child.kill("SIGTERM") }
    const timer = setTimeout(stop, COMPLETION_TIMEOUT_MS)
    timer.unref?.()
    signal.addEventListener("abort", stop, { once: true })
    child.once("error", (error) => { clearTimeout(timer); rejectRun(error) })
    child.once("close", (code) => {
      clearTimeout(timer)
      signal.removeEventListener("abort", stop)
      if (signal.aborted) { rejectRun(new Error("Cancelled.")); return }
      const out = Buffer.concat(stdout).toString("utf8")
      if (code === 0 || out.trim()) { resolveRun(out); return }
      rejectRun(new Error(stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? `The agent exited with status ${code ?? "unknown"}.`))
    })
    child.stdin.on("error", () => undefined)
    child.stdin.end(input)
  })
}

/**
 * Claude refuses to start inside another Claude session, which it
 * detects from these variables. The editor may have been opened from one, but
 * the agent it starts is a separate session.
 */
function childEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { CLAUDECODE: _session, CLAUDE_CODE_ENTRYPOINT: _entry, ...rest } = env
  return rest
}

/**
 * The first executable named `command` on PATH. On Windows `.exe` and `.com`
 * count, and a `.cmd` only when it is an npm shim whose script exists: the host
 * starts Node on that script, since running the `.cmd` needs a shell, which
 * would mangle the arguments (`launchCommand`).
 */
export async function findOnPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  extraPath: (env: NodeJS.ProcessEnv) => Promise<string[]> = windowsExtraPath,
): Promise<string | undefined> {
  const windows = platform === "win32"
  const folders = (env.PATH ?? env.Path ?? "").split(windows ? ";" : ":").filter(Boolean)
  return await searchFolders(command, folders, windows)
    // The PATH above is the one this process started with; see `windowsExtraPath`.
    ?? (windows ? await searchFolders(command, (await extraPath(env)).filter((folder) => !folders.includes(folder)), true) : undefined)
}

async function searchFolders(command: string, folders: readonly string[], windows: boolean): Promise<string | undefined> {
  const extensions = windows ? [".exe", ".com", ".cmd"] : [""]
  for (const directory of folders) {
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`)
      try {
        if (!(await stat(candidate)).isFile()) continue
        await access(candidate, windows ? constants.F_OK : constants.X_OK)
        if (extension === ".cmd" && !(await npmShimScript(candidate))) continue
        return candidate
      } catch { /* keep looking */ }
    }
  }
  return undefined
}
