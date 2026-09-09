import { spawn as nodeSpawn } from "node:child_process"
import { promises as fsp } from "node:fs"
import path from "node:path"
import { StringDecoder } from "node:string_decoder"

export interface RunChildPort {
  stdout: { on(event: "data", cb: (chunk: Buffer) => void): unknown }
  stderr: { on(event: "data", cb: (chunk: Buffer) => void): unknown }
  on(event: "exit", cb: (code: number | null, signal: string | null) => void): unknown
  on(event: "error", cb: (err: Error) => void): unknown
  kill(signal?: string): unknown
  pid?: number
}

export type SpawnFn = (shell: string, args: string[], options: { cwd: string; detached?: boolean }) => RunChildPort

export interface CodeRunArtifact {
  name: string
  dataUrl: string
}

export interface CodeRunResult {
  exitCode: number | null
  timedOut: boolean
  stdout: string
  stderr: string
  durationMs: number
  artifacts: CodeRunArtifact[]
}

export interface CodeRunRequest {
  runId: string
  cwd: string
  command: string
  shell: string
  timeoutMs: number
  onOutput: (chunk: string) => void
  /**
   * Completion may need to finish durable work (such as removing the private
   * workspace) before another run is allowed to start.  Keep the manager
   * active until that work settles.
   */
  onResult: (result: CodeRunResult) => void | Promise<void>
}

export interface CodeRunManager {
  start(request: CodeRunRequest): void
  kill(): void
  isRunning(): boolean
}

const ARTIFACT_EXTENSIONS = [".png", ".jpg", ".jpeg", ".svg"] as const
const MAX_ARTIFACTS = 8
const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024
const MAX_CAPTURE_BYTES = 256 * 1024

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
}

interface FileSnapshot {
  size: number
  mtimeMs: number
}

type FileSnapshots = Map<string, FileSnapshot>

async function snapshotFiles(dir: string): Promise<FileSnapshots> {
  try {
    const names = await fsp.readdir(dir)
    const entries = await Promise.all(
      names.map(async (name) => {
        try {
          const stat = await fsp.stat(path.join(dir, name))
          return stat.isFile() ? ([name, { size: stat.size, mtimeMs: stat.mtimeMs }] as const) : null
        } catch {
          return null
        }
      }),
    )
    return new Map(entries.filter((entry): entry is readonly [string, FileSnapshot] => entry !== null))
  } catch {
    return new Map()
  }
}

async function collectArtifacts(dir: string, before: FileSnapshots): Promise<CodeRunArtifact[]> {
  let names: string[]
  try {
    names = await fsp.readdir(dir)
  } catch {
    return []
  }
  const candidates = names.filter((name) => ARTIFACT_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext)))
  const artifacts: CodeRunArtifact[] = []
  for (const name of candidates) {
    try {
      const filePath = path.join(dir, name)
      const stat = await fsp.stat(filePath)
      if (!stat.isFile() || stat.size > MAX_ARTIFACT_BYTES) continue
      const previous = before.get(name)
      if (previous && previous.size === stat.size && previous.mtimeMs === stat.mtimeMs) continue
      const bytes = await fsp.readFile(filePath)
      const ext = path.extname(name).toLowerCase()
      const mime = MIME_BY_EXT[ext] ?? "application/octet-stream"
      artifacts.push({ name, dataUrl: `data:${mime};base64,${bytes.toString("base64")}` })
      if (artifacts.length >= MAX_ARTIFACTS) break
    } catch {
      // skip unreadable artifacts
    }
  }
  return artifacts
}

/**
 * Runs one code-block command at a time in the main process, capturing
 * stdout/stderr, enforcing a timeout, and collecting new or modified image
 * artifacts (matplotlib savefig etc.) written to the workspace directory.
 */
function spawnCodeProcess(shell: string, args: string[], options: { cwd: string }): RunChildPort {
  return nodeSpawn(shell, args, {
    cwd: options.cwd,
    detached: process.platform !== "win32",
  }) as unknown as RunChildPort
}

export function createCodeRunManager(spawnImpl: SpawnFn = spawnCodeProcess): CodeRunManager {
  let active: { child: RunChildPort; terminate: () => void } | null = null
  let starting = false
  let timedOut = false

  return {
    isRunning: () => active !== null || starting,
    kill: () => {
      if (!active) throw new Error("No code run in progress")
      active.terminate()
    },
    start: (request) => {
      if (active || starting) throw new Error("A code run is already in progress")
      starting = true
      const startTime = Date.now()
      let stdout = ""
      let stderr = ""
      let streamedOutput = 0
      let settled = false
      timedOut = false
      let child: RunChildPort | null = null
      let timeout: ReturnType<typeof setTimeout> | null = null
      let forceKillTimer: ReturnType<typeof setTimeout> | null = null
      const stdoutDecoder = new StringDecoder("utf8")
      const stderrDecoder = new StringDecoder("utf8")

      const capture = (stream: "stdout" | "stderr", text: string) => {
        if (stream === "stdout") {
          const remaining = MAX_CAPTURE_BYTES - stdout.length
          if (remaining > 0) stdout += text.slice(0, remaining)
        } else {
          const remaining = MAX_CAPTURE_BYTES - stderr.length
          if (remaining > 0) stderr += text.slice(0, remaining)
        }
        const remainingStream = MAX_CAPTURE_BYTES - streamedOutput
        if (remainingStream > 0) {
          const visible = text.slice(0, remainingStream)
          streamedOutput += visible.length
          if (visible !== "") request.onOutput(visible)
        }
      }

      const finish = async (exitCode: number | null, before: FileSnapshots) => {
        if (settled) return
        settled = true
        if (forceKillTimer) clearTimeout(forceKillTimer)
        capture("stdout", stdoutDecoder.end())
        capture("stderr", stderrDecoder.end())
        const artifacts = await collectArtifacts(request.cwd, before)
        try {
          await request.onResult({
            exitCode,
            timedOut,
            stdout,
            stderr,
            durationMs: Date.now() - startTime,
            artifacts,
          })
        } finally {
          active = null
        }
      }

      // Snapshot the workspace before spawning so files the run creates are
      // never mistaken for pre-existing ones.
      void snapshotFiles(request.cwd).then((before) => {
        starting = false
        if (settled) return
        try {
          child = spawnImpl(request.shell, ["-c", request.command], { cwd: request.cwd })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          void Promise.resolve(request.onResult({ exitCode: null, timedOut: false, stdout: "", stderr: message, durationMs: 0, artifacts: [] }))
          return
        }

        const sendSignal = (signal: "SIGTERM" | "SIGKILL") => {
          try {
            if (process.platform !== "win32" && child?.pid) {
              process.kill(-child.pid, signal)
            } else {
              child?.kill(signal)
            }
          } catch {
            // already gone
          }
        }
        const terminate = () => {
          sendSignal("SIGTERM")
          forceKillTimer = setTimeout(() => {
            if (!settled) sendSignal("SIGKILL")
          }, 500)
        }
        active = { child, terminate }

        timeout = setTimeout(() => {
          timedOut = true
          terminate()
        }, request.timeoutMs)

        child.stdout.on("data", (chunk: Buffer) => {
          capture("stdout", stdoutDecoder.write(chunk))
        })
        child.stderr.on("data", (chunk: Buffer) => {
          capture("stderr", stderrDecoder.write(chunk))
        })
        child.on("error", (err) => {
          if (timeout) clearTimeout(timeout)
          const message = err instanceof Error ? err.message : String(err)
          if (stderr === "") stderr = message
          void finish(null, before)
        })
        child.on("exit", (code) => {
          if (timeout) clearTimeout(timeout)
          void finish(code, before)
        })
      })
    },
  }
}
