import { fork, spawn, type ChildProcess } from "node:child_process"
import { connect, type Socket } from "node:net"
import type { OperationContext } from "@underleaf/application-core/render"
import { RuntimeError } from "../errors"
import { resolveNodeWorkerScript } from "../workers/worker-script"
import { isStandaloneBinary, standaloneWorkerEnvironment } from "../standalone"
import { typstDefaultFontDirectory, typstEngineFile } from "./typst-engine"
import { encodeMessage, MessageDecoder, TYPST_SERVER_DISABLE_ENV, TYPST_SERVER_ENV, typstServerSocket } from "./typst-server-protocol"

export interface NativeCompilerDiagnostic {
  severity: "error" | "warning" | "info"
  message: string
  package?: string
  path?: string
  range?: string
}

export interface NativeCompilerResult {
  bytes: Uint8Array
  pageCount: number
  diagnostics: readonly NativeCompilerDiagnostic[]
  /** Raw layout probe values; present only when `probeSelector` was requested. */
  probes?: readonly unknown[]
}

export interface NativeCompilerAsset {
  path: string
  bytes: Uint8Array
}

export interface NativeCompileRequest {
  workspace: string
  mainFilePath: string
  fontDirectory: string
  source: string
  assets: readonly NativeCompilerAsset[]
  pdfTags?: boolean
  creationTimestamp?: number
  probeSelector?: string
}

const MAX_PROBES = 10_000

type CompilerResponse =
  | { ok: true; bytes: Uint8Array; pageCount: number; diagnostics: NativeCompilerDiagnostic[]; probes?: unknown[] }
  | { ok: false; diagnostics: NativeCompilerDiagnostic[]; error?: string }

const DEFAULT_TIMEOUT_MS = 120_000
const CHILD_KILL_GRACE_MS = 2_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isDiagnostic(value: unknown): value is NativeCompilerDiagnostic {
  if (!isRecord(value)) return false
  if (!(value.severity === "error" || value.severity === "warning" || value.severity === "info")) return false
  if (typeof value.message !== "string") return false
  return Object.keys(value).every((key) => ["severity", "message", "package", "path", "range"].includes(key))
    && ["package", "path", "range"].every((key) => value[key] === undefined || typeof value[key] === "string")
}

/** Validate the complete IPC result before exposing any bytes or diagnostics. */
export function parseCompilerResponse(value: unknown): CompilerResponse | undefined {
  if (!isRecord(value) || typeof value.ok !== "boolean" || !Array.isArray(value.diagnostics)) return undefined
  if (!value.diagnostics.every(isDiagnostic)) return undefined
  const diagnostics = value.diagnostics
  if (value.ok) {
    if (!Object.keys(value).every((key) => ["ok", "bytes", "pageCount", "diagnostics", "probes"].includes(key))) return undefined
    if (!(value.bytes instanceof Uint8Array) || value.bytes.byteLength === 0) return undefined
    if (!Number.isSafeInteger(value.pageCount) || (value.pageCount as number) < 1) return undefined
    if (value.probes !== undefined && (!Array.isArray(value.probes) || value.probes.length > MAX_PROBES || !value.probes.every(isRecord))) return undefined
    return {
      ok: true,
      bytes: value.bytes,
      pageCount: value.pageCount as number,
      diagnostics,
      ...(Array.isArray(value.probes) ? { probes: value.probes } : {}),
    }
  }
  if (!Object.keys(value).every((key) => ["ok", "diagnostics", "error"].includes(key))) return undefined
  if (value.error !== undefined && typeof value.error !== "string") return undefined
  return {
    ok: false,
    diagnostics,
    ...(typeof value.error === "string" ? { error: value.error } : {}),
  }
}

function diagnosticMessage(diagnostics: readonly NativeCompilerDiagnostic[], detail?: string): string {
  const error = diagnostics.find((diagnostic) => diagnostic.severity === "error")
  if (error?.message) return `Typst compilation failed: ${error.message}`
  return `Typst compilation failed.${detail ? ` ${detail}` : ""}`
}

function runtimeExecArguments(): string[] {
  const bunVersion = (process.versions as typeof process.versions & { bun?: string }).bun
  return bunVersion ? [] : ["--max-old-space-size=1024"]
}

function stopChild(child: ChildProcess, onStopped: () => void): void {
  if (child.exitCode !== null || child.signalCode !== null) {
    onStopped()
    return
  }

  let finished = false
  const finish = (): void => {
    if (finished) return
    finished = true
    clearTimeout(graceTimer)
    child.removeListener("exit", finish)
    onStopped()
  }
  const graceTimer = setTimeout(finish, CHILD_KILL_GRACE_MS)
  child.once("exit", finish)

  const kill = (): void => {
    if (child.exitCode !== null || child.signalCode !== null) {
      finish()
      return
    }
    try {
      child.kill("SIGKILL")
    } catch {
      finish()
    }
  }
  if (child.pid === undefined) {
    child.once("spawn", kill)
    child.once("error", finish)
  } else {
    kill()
  }
}

function failedResponse(response: Extract<CompilerResponse, { ok: false }>): RuntimeError {
  return new RuntimeError("RENDER_FAILED", diagnosticMessage(response.diagnostics, response.error))
}

/** Compile in a disposable subprocess so SIGKILL can stop synchronous native work. */
export async function compileTypstInWorker(
  request: NativeCompileRequest,
  context: OperationContext | undefined,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onCompileStart?: () => void,
): Promise<NativeCompilerResult> {
  if (context?.signal?.aborted) {
    return Promise.reject(new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context.signal.reason }))
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    return Promise.reject(new RuntimeError("INVALID_INPUT", "The Typst compiler timeout must be a positive integer."))
  }

  const startedAt = Date.now()
  const standalone = isStandaloneBinary()
  const workerExtension = import.meta.url.endsWith(".ts") ? ".ts" : ".js"
  const workerPath = standalone ? undefined : await resolveNodeWorkerScript("compiler-worker", new URL(`./compiler-worker${workerExtension}`, import.meta.url), context?.signal)
  if (context?.signal?.aborted) {
    throw new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context.signal.reason })
  }
  if (Date.now() - startedAt >= timeoutMs) {
    throw new RuntimeError("TIMEOUT", `Typst rendering exceeded the ${timeoutMs} ms deadline.`, { retryable: true })
  }

  const [engineFile, defaultFontDirectory] = await Promise.all([typstEngineFile(), typstDefaultFontDirectory()])
  const engine = { engineFile, defaultFontDirectory }
  if (context?.signal?.aborted) {
    throw new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context.signal.reason })
  }

  if (process.env[TYPST_SERVER_DISABLE_ENV] !== "1") {
    const deadline = startedAt + timeoutMs
    const configuration = [process.execPath, workerPath ?? "standalone", engineFile, request.fontDirectory, defaultFontDirectory]
    return compileOnWarmServer({ ...request, ...engine }, configuration, workerPath, deadline, timeoutMs, context, onCompileStart)
  }

  return new Promise((resolve, reject) => {
    // The single-file executable re-enters itself in the compiler role.
    const child = workerPath === undefined
      ? spawn(process.execPath, [], {
        env: standaloneWorkerEnvironment("compiler-worker"),
        serialization: "advanced",
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      })
      : fork(workerPath, [], {
        execArgv: runtimeExecArguments(),
        serialization: "advanced",
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      })
    let settled = false
    let compileStarted = false
    let stderr = ""
    child.stderr?.on("data", (chunk: Uint8Array) => {
      if (stderr.length < 4_096) stderr += Buffer.from(chunk).toString("utf8").slice(0, 4_096 - stderr.length)
    })
    const cleanup = (): void => {
      clearTimeout(timer)
      context?.signal?.removeEventListener("abort", abort)
      child.removeListener("message", onMessage)
      child.removeListener("error", onChildError)
      child.removeListener("exit", onUnexpectedExit)
    }
    const settle = (action: () => void): void => {
      if (settled) return
      settled = true
      cleanup()
      action()
    }
    const rejectAfterStop = (error: RuntimeError): void => {
      if (settled) return
      settled = true
      cleanup()
      stopChild(child, () => reject(error))
    }
    const abort = (): void => rejectAfterStop(new RuntimeError(
      "CANCELLED",
      "Rendering was cancelled.",
      { cause: context?.signal?.reason },
    ))
    const timer = setTimeout(() => rejectAfterStop(new RuntimeError(
      "TIMEOUT",
      `Typst rendering exceeded the ${timeoutMs} ms deadline.`,
      { retryable: true },
    )), Math.max(1, timeoutMs - (Date.now() - startedAt)))
    const onMessage = (message: unknown): void => {
      if (isRecord(message) && message.type === "compile-started" && Object.keys(message).length === 1) {
        if (compileStarted) {
          rejectAfterStop(new RuntimeError("RENDER_FAILED", "Typst compiler sent duplicate progress messages."))
          return
        }
        compileStarted = true
        try {
          onCompileStart?.()
        } catch (error) {
          rejectAfterStop(new RuntimeError("INTERNAL", "Typst compile progress callback failed.", { cause: error }))
        }
        return
      }
      const response = parseCompilerResponse(message)
      if (!response) {
        rejectAfterStop(new RuntimeError("RENDER_FAILED", "Typst compiler returned an invalid subprocess response."))
        return
      }
      if (!response.ok) {
        settle(() => reject(failedResponse(response)))
        child.disconnect()
        return
      }
      settle(() => resolve({
        bytes: Uint8Array.from(response.bytes),
        pageCount: response.pageCount,
        diagnostics: response.diagnostics,
        ...(response.probes ? { probes: response.probes } : {}),
      }))
      child.disconnect()
    }
    const onChildError = (error: Error): void => settle(() => reject(new RuntimeError(
      "RENDER_FAILED",
      "The isolated Typst compiler process failed.",
      { cause: error },
    )))
    const onUnexpectedExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (!settled) {
        const detail = stderr.trim()
        settle(() => reject(new RuntimeError(
          "RENDER_FAILED",
          `Typst compiler process exited before returning a result (${signal ?? code ?? "unknown"}; compileStarted=${compileStarted}).`,
          detail ? { cause: new Error(detail) } : undefined,
        )))
      }
    }

    child.on("message", onMessage)
    child.once("error", onChildError)
    child.once("exit", onUnexpectedExit)
    context?.signal?.addEventListener("abort", abort, { once: true })
    if (context?.signal?.aborted) {
      abort()
      return
    }
    child.send({ ...request, ...engine }, (error) => {
      if (error) rejectAfterStop(new RuntimeError("RENDER_FAILED", "The Typst compile request could not be sent to its subprocess.", { cause: error }))
    })
  })
}

const SERVER_START_TIMEOUT_MS = 15_000

function startWarmServer(socketPath: string, workerPath: string | undefined): void {
  // Detached so it outlives this (often short-lived) process; it exits when idle.
  const child = workerPath === undefined
    ? spawn(process.execPath, [], { detached: true, stdio: "ignore", windowsHide: true, env: { ...standaloneWorkerEnvironment("compiler-worker"), [TYPST_SERVER_ENV]: socketPath } })
    : spawn(process.execPath, [...runtimeExecArguments(), workerPath], { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, [TYPST_SERVER_ENV]: socketPath } })
  child.once("error", () => undefined)
  child.unref()
}

function connectOnce(socketPath: string): Promise<Socket | undefined> {
  return new Promise((resolve) => {
    const socket = connect(socketPath)
    socket.once("connect", () => { socket.removeAllListeners("error"); resolve(socket) })
    socket.once("error", () => { socket.destroy(); resolve(undefined) })
  })
}

/** Connect to the warm server for this configuration, starting it when none answers. */
async function connectWarmServer(socketPath: string, workerPath: string | undefined, deadline: number, signal?: AbortSignal): Promise<Socket> {
  const existing = await connectOnce(socketPath)
  if (existing) return existing
  startWarmServer(socketPath, workerPath)
  const giveUp = Math.min(deadline, Date.now() + SERVER_START_TIMEOUT_MS)
  for (let wait = 20; Date.now() < giveUp; wait = Math.min(wait * 2, 200)) {
    if (signal?.aborted) throw new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: signal.reason })
    await new Promise((resolve) => setTimeout(resolve, wait))
    const socket = await connectOnce(socketPath)
    if (socket) return socket
  }
  if (Date.now() >= deadline) throw new RuntimeError("TIMEOUT", "The Typst compiler did not start before the render deadline.", { retryable: true })
  throw new RuntimeError("RENDER_FAILED", "The Typst compile server did not start.")
}

class ServerLost extends Error {}

/**
 * Compile on the warm server: a long-lived process that keeps the WebAssembly
 * compiler and fonts loaded, so only the first render after a quiet period pays
 * to start it. On timeout or cancellation the server is killed, since a running
 * compile cannot be interrupted; the next render starts a fresh one.
 */
async function compileOnWarmServer(
  request: NativeCompileRequest & { engineFile: string, defaultFontDirectory: string },
  configuration: readonly string[],
  workerPath: string | undefined,
  deadline: number,
  timeoutMs: number,
  context: OperationContext | undefined,
  onCompileStart?: () => void,
): Promise<NativeCompilerResult> {
  const socketPath = typstServerSocket(configuration)
  // A server can exit between accepting and answering (idle shutdown, or another
  // client killed it); start over once if the compile had not begun.
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await compileOnSocket(await connectWarmServer(socketPath, workerPath, deadline, context?.signal), request, deadline, timeoutMs, context, onCompileStart)
    } catch (error) {
      if (!(error instanceof ServerLost) || attempt >= 1) {
        if (error instanceof ServerLost) throw new RuntimeError("RENDER_FAILED", "The Typst compile server stopped before returning a result.")
        throw error
      }
    }
  }
}

function compileOnSocket(
  socket: Socket,
  request: NativeCompileRequest,
  deadline: number,
  timeoutMs: number,
  context: OperationContext | undefined,
  onCompileStart?: () => void,
): Promise<NativeCompilerResult> {
  return new Promise((resolve, reject) => {
    const decoder = new MessageDecoder()
    let serverPid: number | undefined
    let compileStarted = false
    let settled = false
    const settle = (action: () => void, killServer = false): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      context?.signal?.removeEventListener("abort", abort)
      socket.removeAllListeners("data")
      socket.removeAllListeners("close")
      socket.on("error", () => undefined)
      socket.destroy()
      if (killServer && serverPid !== undefined) {
        try { process.kill(serverPid, "SIGKILL") } catch { /* already gone */ }
      }
      action()
    }
    const abort = (): void => settle(() => reject(new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context?.signal?.reason })), true)
    const timer = setTimeout(() => settle(() => reject(new RuntimeError(
      "TIMEOUT",
      `Typst rendering exceeded the ${timeoutMs} ms deadline.`,
      { retryable: true },
    )), true), Math.max(1, deadline - Date.now()))
    socket.on("data", (chunk: Buffer) => {
      let messages: unknown[]
      try { messages = decoder.push(chunk) } catch {
        settle(() => reject(new RuntimeError("RENDER_FAILED", "Typst compiler returned an invalid response.")), true)
        return
      }
      for (const message of messages) {
        if (settled) return
        if (isRecord(message) && message.type === "hello" && Number.isSafeInteger(message.pid)) {
          serverPid = message.pid as number
          continue
        }
        if (isRecord(message) && message.type === "compile-started" && Object.keys(message).length === 1) {
          if (compileStarted) {
            settle(() => reject(new RuntimeError("RENDER_FAILED", "Typst compiler sent duplicate progress messages.")), true)
            return
          }
          compileStarted = true
          try {
            onCompileStart?.()
          } catch (error) {
            settle(() => reject(new RuntimeError("INTERNAL", "Typst compile progress callback failed.", { cause: error })))
          }
          continue
        }
        const response = parseCompilerResponse(message)
        if (!response) {
          settle(() => reject(new RuntimeError("RENDER_FAILED", "Typst compiler returned an invalid response.")), true)
          return
        }
        if (!response.ok) {
          settle(() => reject(failedResponse(response)))
          return
        }
        settle(() => resolve({
          bytes: Uint8Array.from(response.bytes),
          pageCount: response.pageCount,
          diagnostics: response.diagnostics,
          ...(response.probes ? { probes: response.probes } : {}),
        }))
        return
      }
    })
    socket.on("error", () => undefined)
    socket.on("close", () => settle(() => reject(compileStarted
      ? new RuntimeError("RENDER_FAILED", "The Typst compile server stopped during the compile.")
      : new ServerLost())))
    context?.signal?.addEventListener("abort", abort, { once: true })
    if (context?.signal?.aborted) {
      abort()
      return
    }
    socket.write(encodeMessage(request))
  })
}
