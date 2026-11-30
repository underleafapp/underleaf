import { DOCUMENT_TARGET_KIND_SCHEMA, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { applyPublishingPreset } from "@underleaf/application-core/presets"
import { listStyles, savedStyleResolver } from "@underleaf/runtime-node/styles/catalog"
import { spawn } from "node:child_process"
import type { CliCommandHandler } from "../context"
import { flagBoolean, flagValue, requiredFlag } from "../arguments"
import { operationId, parseDocumentTarget, parseRevisionExpectation } from "../helpers"

export const systemCommands: Readonly<Record<string, CliCommandHandler>> = {
  capabilities: async ({ runtime, args }) => {
    const targetKind = flagValue(args, "target-kind")
    if (targetKind === undefined) return runtime.discovery.capabilities()
    const parsed = DOCUMENT_TARGET_KIND_SCHEMA.safeParse(targetKind)
    if (!parsed.success) throw new SystemCommandError("INVALID_INPUT", "Target kind must be local.")
    return runtime.discovery.capabilities({ targetKinds: [parsed.data] })
  },
  "fonts list": async ({ runtime }) => runtime.discovery.fonts(),
  "presets list": async ({ runtime }) => runtime.discovery.presets(),
  "presets apply": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return applyPublishingPreset(runtime.operations, {
      target,
      presetId: requiredFlag(args, "preset"),
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
    }, actor, signal, savedStyleResolver())
  },
  "styles list": async () => listStyles(),
  "styles apply": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return applyPublishingPreset(runtime.operations, {
      target,
      presetId: requiredFlag(args, "style"),
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
    }, actor, signal, savedStyleResolver())
  },
  "formats list": async ({ runtime }) => runtime.discovery.formats(),
  "schemas get": async ({ runtime, args }) => {
    const nodeType = requiredFlag(args, "node-type")
    const schema = runtime.discovery.nodeSchema(nodeType)
    if (!schema) throw new SystemCommandError("CAPABILITY_UNAVAILABLE", `No active document schema is registered for '${nodeType}'.`)
    return schema
  },
  doctor: async ({ runtime }) => ({
    apiVersion: 1,
    capabilities: runtime.discovery.capabilities(),
  }),
  open: async ({ runtime, args, io, signal }) => flagValue(args, "target") === undefined
    ? openHome(runtime, io, !flagBoolean(args, "no-launch"), signal)
    : openLocalFile(runtime, parseDocumentTarget(args), io, !flagBoolean(args, "no-launch"), signal),
}

/**
 * Start the editor on its home screen, the documents in this folder, and
 * keep it running until interrupted.
 */
async function openHome(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  io: Parameters<CliCommandHandler>[0]["io"],
  launch: boolean,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!runtime.live.openHome) throw new SystemCommandError("CAPABILITY_UNAVAILABLE", "This runtime has no editor home screen. Open a file with --target.")
  const { url } = await runtime.live.openHome(signal)
  io.writeStderr(`Underleaf is running at ${url}\nEvery change is saved to its file. Press Ctrl+C to stop.\n`)
  if (launch && io.isTTY) await openLocation(url).catch(() => undefined)
  await new Promise<void>((resolve) => {
    const stop = () => {
      process.off("SIGINT", stop)
      process.off("SIGTERM", stop)
      resolve()
    }
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)
    if (signal?.aborted) stop()
    signal?.addEventListener("abort", stop, { once: true })
    // The desktop app holds our stdin open; when the app goes away (even if it crashes), stop too.
    if (process.env.UNDERLEAF_EXIT_WITH_STDIN === "1") {
      process.stdin.once("end", stop)
      process.stdin.once("close", stop)
      process.stdin.resume()
    }
  })
  return { url, closed: true }
}

/**
 * Open a local file in the local editor (served from this machine) and keep
 * it written until interrupted. The URL is printed first so
 * scripts and agents can use it.
 */
async function openLocalFile(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  target: DocumentTarget,
  io: Parameters<CliCommandHandler>[0]["io"],
  launch: boolean,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const session = await runtime.live.openFile({ target }, signal)
  io.writeStderr(`Editing ${session.path} at ${session.url}\nThe file is saved on every change. Press Ctrl+C to stop.\n`)
  if (launch && io.isTTY) await openLocation(session.url).catch(() => undefined)
  const stop = () => { void session.close() }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  signal?.addEventListener("abort", stop, { once: true })
  try {
    await session.closed
  } finally {
    process.off("SIGINT", stop)
    process.off("SIGTERM", stop)
  }
  return { target: { kind: "local", path: session.path }, sessionId: session.sessionId, url: session.url, closed: true }
}

function openLocation(location: string): Promise<void> {
  const [command, args] = process.platform === "darwin"
    ? ["open", [location]]
    : process.platform === "win32"
      ? ["explorer.exe", [location]]
      : ["xdg-open", [location]]
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true })
    } catch (error) {
      reject(error)
      return
    }
    child.once("error", reject)
    child.once("spawn", () => {
      child.unref()
      resolve()
    })
  })
}

export class SystemCommandError extends Error {
  constructor(readonly code: "INVALID_INPUT" | "CAPABILITY_UNAVAILABLE", message: string) {
    super(message)
    this.name = "SystemCommandError"
  }
}
