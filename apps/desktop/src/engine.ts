/**
 * The engine: `underleaf-mcp engine`, the Rust program beside the app that reads and writes
 * documents, keeps their history and runs the agents (crates/underleaf-engine). It answers
 * JSON lines on stdin and stdout; see that crate for the shape.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import readline from "node:readline"
import { app } from "electron"

type Pending = { resolve: (value: unknown) => void; reject: (error: unknown) => void; onEvent?: (event: unknown) => void }

const MCP = process.platform === "win32" ? "underleaf-mcp.exe" : "underleaf-mcp"

/** `underleaf-mcp` beside the app's executable; `UNDERLEAF_ENGINE` or the repository's debug build when run from source. */
export function enginePath(): string {
  if (process.env.UNDERLEAF_ENGINE) return process.env.UNDERLEAF_ENGINE
  const beside = path.join(path.dirname(process.execPath), MCP)
  if (app.isPackaged || existsSync(beside)) return beside
  const repo = path.resolve(app.getAppPath(), "../..")
  for (const profile of ["release", "debug"]) {
    const built = path.join(repo, "target", profile, MCP)
    if (existsSync(built)) return built
  }
  return MCP
}

export class Engine {
  private child: ChildProcessWithoutNullStreams | null = null
  private next = 1
  private pending = new Map<number, Pending>()
  private listeners = new Set<(name: string, payload: unknown) => void>()

  /** Events the engine sends to every window (`editor-changed`, `agents-approval`, ...). */
  onEmit(listener: (name: string, payload: unknown) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private start(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child
    const child = spawn(enginePath(), ["engine"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: process.env })
    this.child = child
    readline.createInterface({ input: child.stdout }).on("line", (line) => this.receive(line))
    child.stderr.on("data", (chunk: Buffer) => process.stderr.write(chunk))
    const failAll = (message: string) => {
      if (this.child === child) this.child = null
      for (const [, pending] of this.pending) pending.reject(message)
      this.pending.clear()
    }
    child.on("error", (error) => failAll(`The Underleaf engine could not start: ${error.message}`))
    child.on("exit", () => failAll("The Underleaf engine stopped. Try again."))
    return child
  }

  private receive(line: string): void {
    let message: { id?: number; ok?: unknown; err?: string; event?: unknown; emit?: string; payload?: unknown }
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.emit) {
      for (const listener of this.listeners) listener(message.emit, message.payload)
      return
    }
    const pending = typeof message.id === "number" ? this.pending.get(message.id) : undefined
    if (!pending) return
    if ("event" in message) {
      pending.onEvent?.(message.event)
      return
    }
    this.pending.delete(message.id!)
    if ("err" in message) pending.reject(message.err)
    else pending.resolve(message.ok ?? null)
  }

  /** One command; `onEvent` hears a streaming command's events. Rejects with the engine's message. */
  call<T = unknown>(cmd: string, args: Record<string, unknown> = {}, onEvent?: (event: unknown) => void): Promise<T> {
    const child = this.start()
    const id = this.next++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, onEvent })
      child.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`)
    })
  }

  stop(): void {
    this.child?.stdin.end()
    this.child = null
  }
}

export const engine = new Engine()

const pendingEditorWrites = new Map<string, Promise<unknown>>()

/** A final save sent during pagehide must reach the engine before the session closes. */
export async function orderedEditorWrite(cmd: "editor_save_delta" | "editor_close", args: Record<string, unknown>): Promise<unknown> {
  const file = String(args.path ?? "")
  const write = (pendingEditorWrites.get(file) ?? Promise.resolve()).catch(() => undefined)
    .then(() => engine.call(cmd, args))
  pendingEditorWrites.set(file, write)
  try {
    return await write
  } finally {
    if (pendingEditorWrites.get(file) === write) pendingEditorWrites.delete(file)
  }
}
