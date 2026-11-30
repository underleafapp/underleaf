import { spawn, execFile, type ChildProcess } from "node:child_process"
import { accessSync, constants, mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app } from "electron"

// The engine is the underleaf CLI (a Bun executable) running `open --root
// <library> --no-launch`. The app finds the installed CLI so that the app and
// `underleaf update` stay on one version; a development build can carry its
// own copy under resources/engine.

const EXE = process.platform === "win32" ? "underleaf.exe" : "underleaf"
const URL_PATTERN = /http:\/\/127\.0\.0\.1:\d+\//

export const INSTALL_HINT = process.platform === "win32"
  ? "powershell -c \"irm https://underleaf.xyz/install.ps1 | iex\""
  : "curl -fsSL https://underleaf.xyz/install.sh | sh"

/** Where the app keeps its documents: <userData>/Documents (on macOS, ~/Library/Application Support/Underleaf/Documents). */
export function libraryDirectory(): string {
  const library = path.join(app.getPath("userData"), "Documents")
  mkdirSync(library, { recursive: true })
  return library
}

/** Apps opened from Finder or a desktop launcher get a bare PATH; agents (claude, codex) live on the login shell's. */
export function loginShellPath(): Promise<string | undefined> {
  if (process.platform === "win32") return Promise.resolve(undefined)
  const shell = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh")
  return new Promise((resolve) => {
    execFile(shell, ["-ilc", "printf '__UNDERLEAF_PATH__%s' \"$PATH\""], { timeout: 4000, encoding: "utf8" }, (_error, stdout) => {
      const marker = (stdout ?? "").indexOf("__UNDERLEAF_PATH__")
      const value = marker < 0 ? "" : stdout.slice(marker + "__UNDERLEAF_PATH__".length).trim()
      resolve(value || undefined)
    })
  })
}

function executable(file: string): boolean {
  try { accessSync(file, process.platform === "win32" ? constants.F_OK : constants.X_OK); return true }
  catch { return false }
}

export interface EngineLocation { file: string, bundled: boolean }

/** The bundled engine (development builds), else ~/.underleaf/bin, else the first `underleaf` on PATH. */
export function findEngine(searchPath: string | undefined): EngineLocation | undefined {
  const bundled = path.join(process.resourcesPath ?? "", "engine", EXE)
  if (process.env.UNDERLEAF_ENGINE && executable(process.env.UNDERLEAF_ENGINE)) return { file: process.env.UNDERLEAF_ENGINE, bundled: true }
  if (app.isPackaged && executable(bundled)) return { file: bundled, bundled: true }
  const candidates = [path.join(os.homedir(), ".underleaf", "bin", EXE)]
  for (const directory of (searchPath ?? "").split(path.delimiter)) if (directory) candidates.push(path.join(directory, EXE))
  const file = candidates.find(executable)
  return file ? { file, bundled: false } : undefined
}

export class Engine {
  private child?: ChildProcess
  url?: string
  location?: EngineLocation
  env: NodeJS.ProcessEnv = process.env

  async start(root: string): Promise<string> {
    this.stop()
    const shellPath = await loginShellPath()
    this.env = { ...process.env, ...(shellPath ? { PATH: shellPath } : {}) }
    const location = findEngine(this.env.PATH)
    if (!location) throw new Error(`Underleaf needs its command-line tool, which this computer does not have. Install it with:\n\n${INSTALL_HINT}`)
    this.location = location
    const child = spawn(location.file, ["open", "--root", root, "--no-launch"], {
      cwd: root,
      env: { ...this.env, UNDERLEAF_EXIT_WITH_STDIN: "1", ELECTRON_RUN_AS_NODE: undefined },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    })
    this.child = child
    return new Promise((resolve, reject) => {
      let buffer = ""
      let settled = false
      const read = (chunk: Buffer) => {
        buffer = (buffer + chunk.toString("utf8")).slice(-16_000)
        const match = !settled && URL_PATTERN.exec(buffer)
        if (match) { settled = true; this.url = match[0]; resolve(match[0]) }
      }
      child.stdout?.on("data", read)
      child.stderr?.on("data", read)
      child.once("error", (error) => { if (!settled) { settled = true; reject(error) } })
      child.once("exit", (code) => {
        if (this.child === child) { this.child = undefined; this.url = undefined }
        if (settled) return
        settled = true
        const detail = buffer.trim().split("\n").slice(-4).join("\n")
        reject(new Error(`Underleaf could not start (status ${code}).\n\n${detail}`))
      })
    })
  }

  stop(): void {
    const child = this.child
    this.child = undefined
    this.url = undefined
    if (!child || child.exitCode !== null) return
    // Closing stdin stops the engine (UNDERLEAF_EXIT_WITH_STDIN), even if this process dies first.
    child.stdin?.end()
    child.kill()
  }
}
