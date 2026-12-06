import { spawn } from "node:child_process"
import path from "node:path"
import { createInterface } from "node:readline"
import { LOCAL_AGENT_NAMES, type LocalAgentId, type LocalAgentSetupEvent } from "@underleaf/contracts/agent/local-agent"

/**
 * Setting an agent up from the app: installing its command-line tool with the
 * vendor's own installer, and signing in through the tool's own browser flow.
 * Underleaf never sees a credential; it only starts the vendor's commands and
 * relays what they print.
 */

const INSTALL_TIMEOUT_MS = 10 * 60_000
const LOGIN_TIMEOUT_MS = 5 * 60_000
const URL_PATTERN = /https:\/\/[^\s"'<>)\]]+/g

/** A command line: the program and its arguments. */
export type CommandLine = readonly [string, ...string[]]

/** Folders the vendors' installers put commands in, which a desktop app's PATH often lacks. */
export function unixExtraFolders(env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME
  return [
    ...(home ? [".local/bin", ".claude/local", ".npm-global/bin", ".bun/bin", ".cargo/bin"].map((folder) => path.join(home, folder)) : []),
    "/opt/homebrew/bin", "/usr/local/bin",
  ]
}

/** `env` with the install folders appended to its PATH, so a tool installed a moment ago runs. */
export function withInstallFolders(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  if (platform === "win32") return env
  const current = (env.PATH ?? "").split(":").filter(Boolean)
  return { ...env, PATH: [...current, ...unixExtraFolders(env).filter((folder) => !current.includes(folder))].join(":") }
}

/**
 * The ways to install an agent, tried in order until one works. `find` says
 * where a helper (npm, Homebrew) is. Empty when there is no way on this computer.
 */
export function installCommands(agent: LocalAgentId, platform: NodeJS.Platform, env: NodeJS.ProcessEnv, find: (command: string) => string | undefined): CommandLine[] {
  const windows = platform === "win32"
  const shell = (script: string): CommandLine => windows
    ? ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script]
    : ["bash", "-c", script]
  if (agent === "claude") {
    return [shell(windows ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash")]
  }
  if (agent === "antigravity") {
    // The vendor's two documented addresses; the first that answers wins.
    return windows
      ? [shell("irm https://antigravity.google/install.ps1 | iex"), shell("irm https://antigravity.google/cli/install.ps1 | iex")]
      : [shell("curl -fsSL https://antigravity.google/cli/install.sh | bash"), shell("curl -fsSL https://antigravity.google/install.sh | bash")]
  }
  const commands: CommandLine[] = []
  const npm = find("npm")
  if (npm) {
    // Into the person's own folder, so no administrator password is needed.
    const prefix = windows ? [] : env.HOME ? ["--prefix", path.join(env.HOME, ".local")] : []
    commands.push(windows ? ["cmd.exe", "/d", "/c", "npm", "install", "-g", "@openai/codex"] : [npm, "install", "-g", ...prefix, "@openai/codex"])
  }
  const brew = windows ? undefined : find("brew")
  if (brew) commands.push([brew, "install", "codex"])
  return commands
}

/** The command that opens the agent's own sign-in (it opens the browser itself). */
export function loginCommand(agent: LocalAgentId, executable: string): CommandLine {
  if (agent === "claude") return [executable, "auth", "login"]
  if (agent === "codex") return [executable, "login"]
  return [executable, "acp", "--login"]
}

/** The `https://` addresses in a line of installer or sign-in output, trailing punctuation removed. */
export function linksIn(line: string): string[] {
  return (line.match(URL_PATTERN) ?? []).map((url) => url.replace(/[.,;:]+$/, ""))
}

export interface RunStep {
  command: CommandLine
  env: NodeJS.ProcessEnv
  timeoutMs: number
  /** Report links the command prints (the sign-in page). */
  links: boolean
}

/** Runs a command, relaying each printed line (and sign-in link) as setup events. Resolves with its exit status. */
export function runStep(step: RunStep, emit: (event: LocalAgentSetupEvent) => void, signal: AbortSignal): Promise<{ ok: boolean; error?: string; cancelled?: boolean }> {
  return new Promise((resolveStep) => {
    if (signal.aborted) { resolveStep({ ok: false, cancelled: true }); return }
    const [program, ...args] = step.command
    let child
    try {
      child = spawn(program, args, { env: step.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    } catch (error) {
      resolveStep({ ok: false, error: error instanceof Error ? error.message : String(error) })
      return
    }
    let last = ""
    const sent = new Set<string>()
    const onLine = (line: string) => {
      const text = line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim()
      if (!text) return
      last = text
      emit({ type: "log", text: text.length > 300 ? `${text.slice(0, 299)}…` : text })
      if (step.links) for (const url of linksIn(text)) if (!sent.has(url)) { sent.add(url); emit({ type: "link", url }) }
    }
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream, crlfDelay: Infinity }).on("line", onLine)
    const stop = () => child.kill("SIGTERM")
    const timer = setTimeout(stop, step.timeoutMs)
    timer.unref?.()
    signal.addEventListener("abort", stop, { once: true })
    const finish = (result: { ok: boolean; error?: string; cancelled?: boolean }) => {
      clearTimeout(timer)
      signal.removeEventListener("abort", stop)
      resolveStep(signal.aborted ? { ok: false, cancelled: true } : result)
    }
    child.once("error", (error) => finish({ ok: false, error: error.message }))
    child.once("close", (code) => finish(code === 0 ? { ok: true } : { ok: false, error: last || `The command exited with status ${code ?? "unknown"}.` }))
  })
}

export interface SetupOptions {
  agent: LocalAgentId
  action: "install" | "login"
  platform?: NodeJS.Platform
  env: NodeJS.ProcessEnv
  /** Where a command is (the agent's own, or a helper such as npm). */
  find: (command: string) => Promise<string | undefined>
  /** The agent's command if it is installed. */
  resolve: () => Promise<string | undefined>
}

/** Installs the agent or signs in to it; the last event is always `done`. */
export async function runSetup(options: SetupOptions, emit: (event: LocalAgentSetupEvent) => void, signal: AbortSignal): Promise<void> {
  const name = LOCAL_AGENT_NAMES[options.agent]
  const platform = options.platform ?? process.platform
  const env = withInstallFolders(options.env, platform)
  const fail = (error: string) => emit({ type: "done", ok: false, error })

  if (options.action === "login") {
    const executable = await options.resolve()
    if (!executable) { fail(`${name} is not installed yet.`); return }
    const result = await runStep({ command: loginCommand(options.agent, executable), env, timeoutMs: LOGIN_TIMEOUT_MS, links: true }, emit, signal)
    if (result.cancelled) fail("Cancelled.")
    else emit(result.ok ? { type: "done", ok: true } : { type: "done", ok: false, error: result.error ?? `Signing in to ${name} did not finish.` })
    return
  }

  const helpers = new Map<string, string>()
  for (const command of ["npm", "brew"]) { const found = await options.find(command); if (found) helpers.set(command, found) }
  const commands = installCommands(options.agent, platform, env, (command) => helpers.get(command))
  if (commands.length === 0) {
    fail(options.agent === "codex" ? "Codex installs with npm, which was not found. Install Node.js from nodejs.org, then try again." : `${name} can't be installed from here.`)
    return
  }
  let error: string | undefined
  for (const command of commands) {
    const result = await runStep({ command, env, timeoutMs: INSTALL_TIMEOUT_MS, links: false }, emit, signal)
    if (result.cancelled) { fail("Cancelled."); return }
    if (result.ok) {
      if (await options.resolve()) { emit({ type: "done", ok: true }); return }
      error = `${name} installed, but its command was not found afterwards.`
      continue
    }
    error = result.error
  }
  fail(error ?? `${name} could not be installed.`)
}
