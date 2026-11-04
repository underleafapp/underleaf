import { AGENT_SCOPES } from "@underleaf/contracts/auth/agent"
import { DOCUMENT_TARGET_KIND_SCHEMA, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { applyPublishingPreset } from "@underleaf/application-core/presets"
import { spawn } from "node:child_process"
import type { CliCommandHandler } from "../context"
import { flagBoolean, flagValue, requiredFlag } from "../arguments"
import { operationId, parseDocumentTarget, parseRevisionExpectation } from "../helpers"

const DEFAULT_API_ORIGIN = "https://underleaf.xyz"

export const systemCommands: Readonly<Record<string, CliCommandHandler>> = {
  capabilities: async ({ runtime, args }) => {
    const targetKind = flagValue(args, "target-kind")
    if (targetKind === undefined) return runtime.discovery.capabilities()
    const parsed = DOCUMENT_TARGET_KIND_SCHEMA.safeParse(targetKind)
    if (!parsed.success) throw new SystemCommandError("INVALID_INPUT", "Target kind must be cloud, local, or live.")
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
    }, actor, signal)
  },
  "account overview": async ({ runtime, args, signal }) => runtime.account.overview({
    profile: flagValue(args, "profile") ?? "default",
  }, signal),
  "formats list": async ({ runtime }) => runtime.discovery.formats(),
  "schemas get": async ({ runtime, args }) => {
    const nodeType = requiredFlag(args, "node-type")
    const schema = runtime.discovery.nodeSchema(nodeType)
    if (!schema) throw new SystemCommandError("CAPABILITY_UNAVAILABLE", `No active document schema is registered for '${nodeType}'.`)
    return schema
  },
  "auth login": async ({ runtime, args, io, signal }) => {
    const pendingLoginId = flagValue(args, "login-id")
    if (pendingLoginId) return runtime.auth.completeLogin({ loginId: pendingLoginId }, signal)
    const name = flagValue(args, "profile") ?? "default"
    const apiUrl = flagValue(args, "api-url") ?? (await runtime.auth.listProfiles()).find((profile) => profile.name === name)?.apiUrl ?? DEFAULT_API_ORIGIN
    const profile = { name, apiUrl }
    const scopes = parseScopes(flagValue(args, "scopes"))
    const challenge = await runtime.auth.beginLogin({ profile, scopes, clientName: flagValue(args, "client-name") ?? "Underleaf CLI" }, signal)
    if (!io.isTTY || flagBoolean(args, "no-wait")) {
      return { pending: true, ...challenge }
    }
    io.writeStderr(`Sign in to Underleaf at ${challenge.verificationUri}\nCode: ${challenge.userCode}\n`)
    try {
      return await runtime.auth.completeLogin({ loginId: challenge.loginId }, signal)
    } catch (error) {
      runtime.auth.cancelLogin({ loginId: challenge.loginId })
      throw error
    }
  },
  "auth status": async ({ runtime, args }) => runtime.auth.status({ profile: flagValue(args, "profile") ?? "default" }),
  "auth complete": async ({ runtime, args, signal }) => runtime.auth.completeLogin({ loginId: requiredFlag(args, "login-id") }, signal),
  "auth cancel": async ({ runtime, args }) => {
    const loginId = requiredFlag(args, "login-id")
    runtime.auth.cancelLogin({ loginId })
    return { loginId, cancelled: true }
  },
  "auth logout": async ({ runtime, args, signal }) => {
    const profile = flagValue(args, "profile") ?? "default"
    await runtime.auth.logout({ profile }, signal)
    return { profile, disconnected: true }
  },
  "profiles list": async ({ runtime }) => runtime.auth.listProfiles(),
  "profiles use": async ({ runtime, args }) => {
    const profile = requiredFlag(args, "profile")
    await runtime.auth.setDefaultProfile({ profile })
    return { profile, selected: true }
  },
  doctor: async ({ runtime }) => ({
    apiVersion: 1,
    capabilities: runtime.discovery.capabilities(),
    profiles: await runtime.auth.listProfiles(),
  }),
  open: async ({ runtime, args, io, signal }) => {
    const target = parseDocumentTarget(args)
    if (target.kind === "local") return openLocalFile(runtime, target, flagValue(args, "profile") ?? "default", io, !flagBoolean(args, "no-launch"), signal)
    const link = await runtime.documents.link(target, signal)
    const location = link.webUrl ?? link.path
    if (!location) throw new SystemCommandError("CAPABILITY_UNAVAILABLE", "The selected target has no openable website URL or local path.")
    const launched = io.isTTY && !flagBoolean(args, "no-launch")
    if (launched) await openLocation(location)
    return { ...link, opened: launched }
  },
}

/**
 * Open a local file in the web editor and keep it written until interrupted.
 * The session URL is printed first so scripts and agents can use it.
 */
async function openLocalFile(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  target: Extract<DocumentTarget, { kind: "local" }>,
  profile: string,
  io: Parameters<CliCommandHandler>[0]["io"],
  launch: boolean,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const session = await runtime.live.openFile({ target, profile }, signal)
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

function parseScopes(input: string | undefined): readonly (typeof AGENT_SCOPES)[number][] {
  if (!input) return [...AGENT_SCOPES]
  const wanted = input.split(",").map((scope) => scope.trim()).filter(Boolean)
  if (wanted.length === 0 || wanted.some((scope) => !AGENT_SCOPES.includes(scope as (typeof AGENT_SCOPES)[number]))) {
    throw new SystemCommandError("INVALID_INPUT", "Scopes must be a comma-separated list of supported Underleaf agent permissions.")
  }
  return [...new Set(wanted)] as (typeof AGENT_SCOPES)[number][]
}

export class SystemCommandError extends Error {
  constructor(readonly code: "INVALID_INPUT" | "CAPABILITY_UNAVAILABLE", message: string) {
    super(message)
    this.name = "SystemCommandError"
  }
}
