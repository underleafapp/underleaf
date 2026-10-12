import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { AuthService } from "@underleaf/runtime-node/auth/service"
import { ProfileStore } from "@underleaf/runtime-node/auth/profiles"
import type { CredentialStore, StoredCredential } from "@underleaf/runtime-node/auth/credentials"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import { runCli } from "../packages/cli/src/runner.ts"

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const FIXTURE_PORT = process.env.UNDERLEAF_ACCEPTANCE_PORT ?? "5199"
if (!/^[1-9]\d{3,4}$/.test(FIXTURE_PORT) || Number(FIXTURE_PORT) < 1024 || Number(FIXTURE_PORT) > 65535) throw new Error("Choose a valid unprivileged browser acceptance port.")
const PENDING_WRITE_TIMEOUT_MS = 25_000

const fixtureConfigSchema = z.object({
  origin: z.string().url(),
  apiBaseUrl: z.string().url(),
  bearerToken: z.string().min(20),
  controlToken: z.string().min(20),
  userId: z.string().min(1),
  grantId: z.string().min(1),
  target: z.object({ kind: z.literal("cloud"), profile: z.string().min(1), documentId: z.string().min(1) }).strict(),
}).passthrough()

type FixtureConfig = z.infer<typeof fixtureConfigSchema>

class EphemeralCredentialStore implements CredentialStore {
  private current: StoredCredential

  constructor(private readonly profileName: string, value: StoredCredential) {
    this.current = structuredClone(value)
  }

  async get(profile: string): Promise<StoredCredential | null> {
    return profile === this.profileName ? structuredClone(this.current) : null
  }

  async set(profile: string, value: StoredCredential): Promise<void> {
    if (profile !== this.profileName) throw new Error("The acceptance helper cannot write credentials for another profile.")
    this.current = structuredClone(value)
  }

  async delete(profile: string): Promise<void> {
    if (profile === this.profileName) this.current = { ...this.current, accessToken: "revoked" }
  }
}

interface CapturedIO {
  stdout: string
  stderr: string
  io: {
    isTTY: false
    writeStdout(text: string): void
    writeStderr(text: string): void
  }
}

function capturedIO(): CapturedIO {
  const value: CapturedIO = {
    stdout: "",
    stderr: "",
    io: {
      isTTY: false,
      writeStdout(text) { value.stdout += text },
      writeStderr(text) { value.stderr += text },
    },
  }
  return value
}

function ensureLocalFixtureOrigin(input: string): string {
  const url = new URL(input)
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.port !== FIXTURE_PORT || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`The fixture API must be http://127.0.0.1:${FIXTURE_PORT}; refusing to send the test credential elsewhere.`)
  }
  return url.origin
}

async function loadConfig(configPath: string): Promise<FixtureConfig> {
  const raw: unknown = JSON.parse(await readFile(path.resolve(configPath), "utf8"))
  const parsed = fixtureConfigSchema.safeParse(raw)
  if (!parsed.success) throw new Error("The fixture config file is malformed or missing required test-only credentials.")
  const origin = ensureLocalFixtureOrigin(parsed.data.apiBaseUrl)
  if (new URL(parsed.data.origin).origin !== origin) throw new Error("The fixture config contains inconsistent API origins.")
  return parsed.data
}

function storedCredential(config: FixtureConfig): StoredCredential {
  return {
    accessToken: config.bearerToken,
    tokenType: "Bearer",
    expiresIn: 24 * 60 * 60,
    refreshToken: "browser-acceptance-unused-refresh-token",
    scope: "documents:read documents:write documents:delete",
    grant: { id: config.grantId, name: "Browser acceptance fixture" },
    user: { id: config.userId, email: `${config.userId}@example.test`, name: "Browser acceptance user" },
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  }
}

async function createAcceptanceRuntime(config: FixtureConfig, stateDirectory: string) {
  const profiles = new ProfileStore(stateDirectory)
  const profile = { name: config.target.profile, apiUrl: config.apiBaseUrl }
  await profiles.save(profile)
  const auth = new AuthService({ profiles, credentials: new EphemeralCredentialStore(profile.name, storedCredential(config)) })
  return createNodeRuntime({ projectRoot: REPOSITORY_ROOT, stateDirectory, source: "cli", auth })
}

function parseCliJson(stdout: string, stderr: string, status: number): unknown {
  if (status !== 0) {
    let message = stderr.trim() || `The CLI command exited with status ${status}.`
    try {
      const value = JSON.parse(stdout) as { error?: { message?: unknown } }
      if (typeof value.error?.message === "string") message = value.error.message
    } catch { /* Prefer the captured diagnostic when output is not JSON. */ }
    throw new Error(message)
  }
  try {
    return JSON.parse(stdout)
  } catch {
    throw new Error("The CLI command did not return one valid JSON result.")
  }
}

async function runCliJson(runtime: UnderleafAgentRuntime, argv: readonly string[]): Promise<unknown> {
  const capture = capturedIO()
  const status = await runCli({ argv: [...argv, "--json"], io: capture.io, runtime })
  return parseCliJson(capture.stdout, capture.stderr, status)
}

async function runDocumentEdit(config: FixtureConfig, mode: "clean-edit" | "dirty-edit"): Promise<void> {
  const stateDirectory = await mkdtemp(path.join(os.tmpdir(), "underleaf-browser-cli-"))
  let runtime: Awaited<ReturnType<typeof createAcceptanceRuntime>> | undefined
  let operationFile: string | undefined
  try {
    runtime = await createAcceptanceRuntime(config, stateDirectory)
    const target = `cloud:${config.target.profile}/${config.target.documentId}`
    const current = await runCliJson(runtime, ["document", "read", "--target", target])
    const read = z.object({ revision: z.string().min(1), serverVersion: z.number().int().positive() }).passthrough().safeParse(current)
    if (!read.success) throw new Error("The real CLI returned an unexpected bounded document read result.")

    const operationId = `browser-acceptance-${mode}-${randomUUID()}`
    const paragraphId = `paragraph-${randomUUID()}`
    const title = mode === "clean-edit" ? "CLI clean-state acceptance" : "CLI dirty-state conflict acceptance"
    const operations = [
      { name: "insertNodes", args: { nodes: [{ id: paragraphId, type: "p", children: [{ text: `${mode} operation ${operationId}` }] }] } },
      { name: "setTitle", args: { title } },
    ]
    operationFile = path.join(stateDirectory, "operations.json")
    await writeFile(operationFile, `${JSON.stringify(operations)}\n`, { mode: 0o600, flag: "wx" })

    if (mode === "dirty-edit") await waitUntilBrowserWriteIsHeld(config)

    const result = await runCliJson(runtime, [
      "document", "apply", "--target", target,
      "--expect-revision", read.data.revision,
      "--expect-version", String(read.data.serverVersion),
      "--operation-id", operationId,
      "--operations", operationFile,
    ])
    const applied = z.object({ ok: z.literal(true), operationId: z.string(), revision: z.string(), serverVersion: z.number().int().positive() }).passthrough().safeParse(result)
    if (!applied.success || applied.data.operationId !== operationId) {
      throw new Error("The CLI operation did not return a successful, matching durable receipt.")
    }
    process.stdout.write(`${JSON.stringify({ mode, operationId, title, revision: applied.data.revision, serverVersion: applied.data.serverVersion, paragraphId })}\n`)
  } finally {
    await runtime?.close().catch(() => undefined)
    await rm(stateDirectory, { recursive: true, force: true })
  }
}

async function control(config: FixtureConfig, action: "state" | "hold-browser-writes" | "release-browser-writes" | "client-errors" | "clear-client-errors"): Promise<unknown> {
  const method = action === "state" || action === "client-errors" ? "GET" : "POST"
  const endpoint = action === "state" ? "state" : action
  const response = await fetch(`${config.apiBaseUrl}/__test/control/${endpoint}`, {
    method,
    headers: { "x-test-control": config.controlToken },
  })
  if (!response.ok) throw new Error(`The browser fixture control request failed (${response.status}).`)
  const body: unknown = await response.json()
  if (action === "client-errors") {
    const parsed = z.object({ recentClientErrors: z.array(z.object({
      capturedAt: z.string(), source: z.enum(["log", "log-error"]), level: z.enum(["error", "warn"]),
      message: z.string().max(1_000), context: z.string().max(2_000).optional(), stack: z.string().max(2_000).optional(), page: z.string().max(1_000).optional(),
    }).strict()).max(40) }).strict().safeParse(body)
    if (!parsed.success) throw new Error("The browser fixture returned invalid client diagnostics.")
    return parsed.data
  }
  if (action === "clear-client-errors") {
    const parsed = z.object({ cleared: z.literal(true) }).strict().safeParse(body)
    if (!parsed.success) throw new Error("The browser fixture did not confirm diagnostic clearing.")
    return parsed.data
  }
  const parsed = z.object({ browserWritesHeld: z.boolean(), pendingBrowserWrites: z.number().int().nonnegative() }).safeParse(body)
  if (!parsed.success) throw new Error("The browser fixture returned invalid write-gate state.")
  return parsed.data
}

async function waitUntilBrowserWriteIsHeld(config: FixtureConfig): Promise<void> {
  const deadline = Date.now() + PENDING_WRITE_TIMEOUT_MS
  while (Date.now() < deadline) {
    const state = await control(config, "state")
    if (!state.browserWritesHeld) throw new Error("Hold browser writes before running dirty-edit.")
    if (state.pendingBrowserWrites > 0) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error("No cookie-authenticated browser document save reached the fixture gate; type into the open document and retry.")
}

async function runTrashRestore(config: FixtureConfig, action: "trash" | "restore"): Promise<void> {
  const stateDirectory = await mkdtemp(path.join(os.tmpdir(), "underleaf-browser-lifecycle-"))
  let runtime: Awaited<ReturnType<typeof createAcceptanceRuntime>> | undefined
  try {
    runtime = await createAcceptanceRuntime(config, stateDirectory)
    const listed = await runCliJson(runtime, ["documents", "list", "--profile", config.target.profile, "--include-trashed", "--limit", "100"])
    const page = z.object({ documents: z.array(z.object({
      target: z.object({ kind: z.literal("cloud"), profile: z.string(), documentId: z.string() }),
      revision: z.string().min(1), serverVersion: z.number().int().positive(), trashed: z.boolean(),
    }).passthrough()) }).passthrough().safeParse(listed)
    if (!page.success) throw new Error("The real CLI returned an unexpected document list result.")
    const item = page.data.documents.find(({ target }) => target.documentId === config.target.documentId)
    if (!item) throw new Error("The acceptance document is missing from the real cloud document list.")
    if (action === "trash" && item.trashed || action === "restore" && !item.trashed) {
      process.stdout.write(`${JSON.stringify({ action, alreadyInRequestedState: true, documentId: item.target.documentId, serverVersion: item.serverVersion })}\n`)
      return
    }
    const operationId = `browser-acceptance-${action}-${randomUUID()}`
    const result = await runCliJson(runtime, [
      "documents", action,
      "--target", `cloud:${item.target.profile}/${item.target.documentId}`,
      "--expect-revision", item.revision,
      "--expect-version", String(item.serverVersion),
      "--operation-id", operationId,
    ])
    const applied = z.object({ ok: z.literal(true), operationId: z.string(), serverVersion: z.number().int().positive() }).passthrough().safeParse(result)
    if (!applied.success || applied.data.operationId !== operationId) throw new Error(`The real CLI could not safely ${action} the acceptance document.`)
    process.stdout.write(`${JSON.stringify({ action, operationId, documentId: item.target.documentId, serverVersion: applied.data.serverVersion })}\n`)
  } finally {
    await runtime?.close().catch(() => undefined)
    await rm(stateDirectory, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const [, , configPath, command] = process.argv
  const parsedCommand = z.enum(["clean-edit", "dirty-edit", "hold-browser-writes", "release-browser-writes", "browser-write-state", "client-errors", "clear-client-errors", "trash-document", "restore-document"]).safeParse(command)
  if (!configPath || !parsedCommand.success) {
    throw new Error("Usage: bun scripts/browser-agent-commands.ts <fixture-config.json> <clean-edit|dirty-edit|trash-document|restore-document|hold-browser-writes|release-browser-writes|browser-write-state|client-errors|clear-client-errors>")
  }
  const action = parsedCommand.data
  const config = await loadConfig(configPath)
  if (action === "clean-edit" || action === "dirty-edit") {
    await runDocumentEdit(config, action)
    return
  }
  if (action === "trash-document" || action === "restore-document") {
    await runTrashRestore(config, action === "trash-document" ? "trash" : "restore")
    return
  }
  const controlAction = action === "browser-write-state" ? "state" : action
  process.stdout.write(`${JSON.stringify(await control(config, controlAction))}\n`)
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : "The browser acceptance command failed."}\n`)
  process.exitCode = 1
})
